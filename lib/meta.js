// Instagram Reels + Facebook Reels via the Meta Graph API.
// Both use "resumable upload" so we can send the local file directly (no public URL needed).
//
// Credentials come from either place:
//   .env        META_PAGE_TOKEN + IG_USER_ID + FB_PAGE_ID   (manual setup via Graph API Explorer)
//   tokens.json meta: { page_token, page_id, ig_user_id }  (the in-app Connect flow, needs META_APP_ID/SECRET)
import fs from "node:fs";
import crypto from "node:crypto";
import { jsonOrThrow, loadTokens, saveTokens, sleep } from "./util.js";
import { publishFile } from "./tunnel.js";

const V = () => process.env.META_API_VERSION || "v21.0";
const GRAPH = () => `https://graph.facebook.com/${V()}`;
const RUPLOAD = () => `https://rupload.facebook.com`;
const SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic", "instagram_content_publish", "business_management"];

function creds() {
  const t = loadTokens().meta || {};
  return {
    token: process.env.META_PAGE_TOKEN || t.page_token,
    igId: process.env.IG_USER_ID || t.ig_user_id,
    pageId: process.env.FB_PAGE_ID || t.page_id,
  };
}

// Either a pasted Page token, or an app id/secret that lets the user click Connect.
export function metaConfigured() {
  return Boolean(process.env.META_PAGE_TOKEN || (process.env.META_APP_ID && process.env.META_APP_SECRET));
}
export function metaConnected(which) {
  const c = creds();
  return Boolean(c.token && (which === "facebook" ? c.pageId : c.igId));
}
export function metaAuthAvailable() {
  return Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET);
}

// ---------- Connect flow (Facebook Login → long-lived user token → permanent Page token) ----------
export function metaAuthUrl(baseUrl) {
  const p = new URLSearchParams({
    client_id: process.env.META_APP_ID,
    redirect_uri: `${baseUrl}/auth/meta/callback`,
    scope: SCOPES.join(","),
    response_type: "code",
    state: crypto.randomBytes(8).toString("hex"),
  });
  return `https://www.facebook.com/${V()}/dialog/oauth?${p}`;
}

export async function metaExchangeCode(code, baseUrl) {
  const id = process.env.META_APP_ID, secret = process.env.META_APP_SECRET;
  // 1. code → short-lived user token
  const short = await jsonOrThrow(
    await fetch(`${GRAPH()}/oauth/access_token?` + new URLSearchParams({ client_id: id, client_secret: secret, redirect_uri: `${baseUrl}/auth/meta/callback`, code })),
    "Meta code exchange"
  );
  // 2. short-lived → long-lived user token (60 days)
  const long = await jsonOrThrow(
    await fetch(`${GRAPH()}/oauth/access_token?` + new URLSearchParams({ grant_type: "fb_exchange_token", client_id: id, client_secret: secret, fb_exchange_token: short.access_token })),
    "Meta token extend"
  );
  // 3. Page token derived from a long-lived user token never expires
  const acc = await jsonOrThrow(
    await fetch(`${GRAPH()}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&access_token=${long.access_token}`),
    "Meta pages"
  );
  const page = (acc.data || []).find((p) => p.instagram_business_account) || acc.data?.[0];
  if (!page) throw new Error("No Facebook Page found on this account. Create a Page and link your Instagram to it first.");
  saveTokens({ meta: {
    page_token: page.access_token, page_id: page.id, page_name: page.name,
    ig_user_id: page.instagram_business_account?.id || null, ig_username: page.instagram_business_account?.username || null,
    obtained_at: Date.now(),
  } });
  return page;
}

// Finds your Page ID + the Instagram professional account linked to it (for the manual .env route).
export async function discoverMetaIds() {
  const { token } = creds();
  const me = await jsonOrThrow(
    await fetch(`${GRAPH()}/me?fields=id,name,instagram_business_account{id,username}&access_token=${token}`),
    "Meta discover"
  );
  return {
    page_id: me.id,
    page_name: me.name,
    ig_user_id: me.instagram_business_account?.id || null,
    ig_username: me.instagram_business_account?.username || null,
  };
}

// ---------- Instagram Reels ----------
export async function postInstagramReel({ filePath, caption, onProgress, options = {} }) {
  const { token, igId } = creds();
  if (!token || !igId) throw new Error("Instagram not connected");

  const wantedTrial = Boolean(options.trial && options.trial !== "off");
  const common = {
    media_type: "REELS",
    caption: caption || "",
    ...(Number.isFinite(options.coverMs) ? { thumb_offset: String(Math.round(options.coverMs)) } : {}),
    access_token: token,
  };

  let container, pub = null;
  if (wantedTrial) {
    // Trial reels only take effect on the URL flow: Instagram fetches the video from a public link.
    pub = await publishFile(filePath, { onProgress });
    onProgress("Creating media container");
    const params = new URLSearchParams({ ...common, video_url: pub.url, trial_params: JSON.stringify({ graduation_strategy: options.trial === "auto" ? "SS_PERFORMANCE" : "MANUAL" }) });
    console.log("[instagram] create container", JSON.stringify(Object.fromEntries([...params].filter(([k]) => k !== "access_token"))));
    container = await jsonOrThrow(await fetch(`${GRAPH()}/${igId}/media`, { method: "POST", body: params }), "IG create container").catch((e) => { pub.close(); throw e; });
    console.log("[instagram] container", JSON.stringify(container));
  } else {
    onProgress("Creating media container");
    const params = new URLSearchParams({ ...common, upload_type: "resumable", share_to_feed: options.shareToFeed === false ? "false" : "true" });
    console.log("[instagram] create container", JSON.stringify(Object.fromEntries([...params].filter(([k]) => k !== "access_token"))));
    container = await jsonOrThrow(await fetch(`${GRAPH()}/${igId}/media`, { method: "POST", body: params }), "IG create container");
    console.log("[instagram] container", JSON.stringify(container));

    onProgress("Uploading video");
    const buf = fs.readFileSync(filePath);
    await jsonOrThrow(
      await fetch(`${RUPLOAD()}/ig-api-upload/${V()}/${container.id}`, {
        method: "POST",
        headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(buf.length), "Content-Type": "application/octet-stream" },
        body: buf,
      }),
      "IG upload"
    );
  }

  onProgress("Processing on Instagram");
  try { await waitForContainer(container.id, token); } finally { pub?.close(); }

  onProgress("Publishing");
  const published = await jsonOrThrow(
    await fetch(`${GRAPH()}/${igId}/media_publish`, {
      method: "POST",
      body: new URLSearchParams({ creation_id: container.id, access_token: token }),
    }),
    "IG publish"
  );

  if (options.comments === false) {
    onProgress("Turning comments off");
    await fetch(`${GRAPH()}/${published.id}`, { method: "POST", body: new URLSearchParams({ comment_enabled: "false", access_token: token }) });
  }

  const media = await jsonOrThrow(
    await fetch(`${GRAPH()}/${published.id}?fields=permalink&access_token=${token}`),
    "IG permalink"
  ).catch(() => ({}));

  return { id: published.id, url: media.permalink || null, note: "Live on Instagram" };
}

async function waitForContainer(containerId, token) {
  for (let i = 0; i < 60; i++) {
    const s = await jsonOrThrow(
      await fetch(`${GRAPH()}/${containerId}?fields=status_code,status&access_token=${token}`),
      "IG status"
    );
    if (s.status_code === "FINISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") {
      throw new Error(`Instagram processing failed: ${s.status || s.status_code}`);
    }
    await sleep(5000);
  }
  throw new Error("Instagram processing timed out");
}

// ---------- Facebook Reels (on a Page) ----------
export async function postFacebookReel({ filePath, caption, onProgress }) {
  const { token, pageId } = creds();
  if (!token || !pageId) throw new Error("Facebook not connected");

  onProgress("Starting upload session");
  const start = await jsonOrThrow(
    await fetch(`${GRAPH()}/${pageId}/video_reels`, {
      method: "POST",
      body: new URLSearchParams({ upload_phase: "start", access_token: token }),
    }),
    "FB reels start"
  );

  onProgress("Uploading video");
  const buf = fs.readFileSync(filePath);
  await jsonOrThrow(
    await fetch(`${RUPLOAD()}/video-upload/${V()}/${start.video_id}`, {
      method: "POST",
      headers: {
        Authorization: `OAuth ${token}`,
        offset: "0",
        file_size: String(buf.length),
        "Content-Type": "application/octet-stream",
      },
      body: buf,
    }),
    "FB reels upload"
  );

  onProgress("Publishing");
  await jsonOrThrow(
    await fetch(`${GRAPH()}/${pageId}/video_reels`, {
      method: "POST",
      body: new URLSearchParams({
        upload_phase: "finish",
        video_id: start.video_id,
        video_state: "PUBLISHED",
        description: caption || "",
        access_token: token,
      }),
    }),
    "FB reels finish"
  );

  onProgress("Processing on Facebook");
  const reelUrl = `https://www.facebook.com/reel/${start.video_id}`;
  let lastErr = null;
  for (let i = 0; i < 36; i++) {
    try {
      const s = await jsonOrThrow(
        await fetch(`${GRAPH()}/${start.video_id}?fields=status&access_token=${token}`),
        "FB reels status"
      );
      const st = s.status || {};
      if (st.video_status === "ready" || st.publishing_phase?.status === "complete") {
        return { id: start.video_id, url: reelUrl, note: "Live on Facebook" };
      }
      if (st.video_status === "error" || st.processing_phase?.status === "error") {
        throw new Error(`Facebook processing failed: ${JSON.stringify(st.processing_phase?.errors || st)}`);
      }
      lastErr = null;
    } catch (e) {
      // Right after "finish", the video node can be unreadable for a while (400 "does not exist").
      // That is not a failed upload, so keep waiting instead of reporting an error.
      if (!/does not exist|missing permissions/i.test(e.message)) throw e;
      lastErr = e;
    }
    await sleep(5000);
  }
  return {
    id: start.video_id,
    url: reelUrl,
    note: lastErr ? "Uploaded. Facebook hasn't confirmed yet — check your Page in a minute." : "Uploaded; still processing on Facebook",
  };
}
