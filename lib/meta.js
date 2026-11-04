// Instagram Reels + Facebook Reels via the Meta Graph API.
// Both use "resumable upload" so we can send the local file directly (no public URL needed).
import fs from "node:fs";
import { jsonOrThrow, sleep } from "./util.js";

const V = () => process.env.META_API_VERSION || "v21.0";
const GRAPH = () => `https://graph.facebook.com/${V()}`;
const RUPLOAD = () => `https://rupload.facebook.com`;

export function metaConfigured() {
  return Boolean(process.env.META_PAGE_TOKEN);
}

// Finds your Page ID + the Instagram professional account linked to it.
export async function discoverMetaIds() {
  const token = process.env.META_PAGE_TOKEN;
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
export async function postInstagramReel({ filePath, caption, onProgress }) {
  const token = process.env.META_PAGE_TOKEN;
  const igId = process.env.IG_USER_ID;
  if (!token || !igId) throw new Error("Instagram not configured (META_PAGE_TOKEN / IG_USER_ID)");

  onProgress("Creating media container");
  const params = new URLSearchParams({
    media_type: "REELS",
    upload_type: "resumable",
    caption: caption || "",
    share_to_feed: "true",
    access_token: token,
  });
  const container = await jsonOrThrow(
    await fetch(`${GRAPH()}/${igId}/media`, { method: "POST", body: params }),
    "IG create container"
  );

  onProgress("Uploading video");
  const buf = fs.readFileSync(filePath);
  await jsonOrThrow(
    await fetch(`${RUPLOAD()}/ig-api-upload/${V()}/${container.id}`, {
      method: "POST",
      headers: {
        Authorization: `OAuth ${token}`,
        offset: "0",
        file_size: String(buf.length),
        "Content-Type": "application/octet-stream",
      },
      body: buf,
    }),
    "IG upload"
  );

  onProgress("Processing on Instagram");
  await waitForContainer(container.id, token);

  onProgress("Publishing");
  const published = await jsonOrThrow(
    await fetch(`${GRAPH()}/${igId}/media_publish`, {
      method: "POST",
      body: new URLSearchParams({ creation_id: container.id, access_token: token }),
    }),
    "IG publish"
  );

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
  const token = process.env.META_PAGE_TOKEN;
  const pageId = process.env.FB_PAGE_ID;
  if (!token || !pageId) throw new Error("Facebook not configured (META_PAGE_TOKEN / FB_PAGE_ID)");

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
  for (let i = 0; i < 60; i++) {
    const s = await jsonOrThrow(
      await fetch(`${GRAPH()}/${start.video_id}?fields=status,permalink_url&access_token=${token}`),
      "FB reels status"
    );
    const st = s.status || {};
    if (st.video_status === "ready" || st.publishing_phase?.status === "complete") {
      return {
        id: start.video_id,
        url: s.permalink_url ? `https://www.facebook.com${s.permalink_url}` : null,
        note: "Live on Facebook",
      };
    }
    if (st.video_status === "error" || st.processing_phase?.status === "error") {
      throw new Error(`Facebook processing failed: ${JSON.stringify(st.processing_phase?.errors || st)}`);
    }
    await sleep(5000);
  }
  return { id: start.video_id, url: null, note: "Uploaded; still processing on Facebook" };
}
