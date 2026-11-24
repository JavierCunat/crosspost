// TikTok Content Posting API.
// Two modes:
//   inbox  – upload to the creator's TikTok inbox as a draft (no audit needed; caption added in-app)
//   direct – post with caption, privacy forced to SELF_ONLY until the app passes TikTok's audit
import fs from "node:fs";
import crypto from "node:crypto";
import { jsonOrThrow, loadTokens, saveTokens, sleep } from "./util.js";

const AUTH_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TOKEN_URL = "https://open.tiktokapis.com/v2/oauth/token/";
const API = "https://open.tiktokapis.com/v2";
const SCOPES = ["user.info.basic", "video.upload", "video.publish"];

export function tiktokConfigured() {
  return Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET);
}
export function tiktokConnected() {
  return Boolean(loadTokens().tiktok?.refresh_token);
}

export function tiktokAuthUrl(baseUrl) {
  const state = crypto.randomBytes(8).toString("hex");
  const p = new URLSearchParams({
    client_key: process.env.TIKTOK_CLIENT_KEY,
    scope: SCOPES.join(","),
    response_type: "code",
    redirect_uri: `${baseUrl}/auth/tiktok/callback`,
    state,
  });
  return `${AUTH_URL}?${p}`;
}

export async function tiktokExchangeCode(code, baseUrl) {
  const data = await jsonOrThrow(
    await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key: process.env.TIKTOK_CLIENT_KEY,
        client_secret: process.env.TIKTOK_CLIENT_SECRET,
        code,
        grant_type: "authorization_code",
        redirect_uri: `${baseUrl}/auth/tiktok/callback`,
      }),
    }),
    "TikTok token"
  );
  if (data.error) throw new Error(`TikTok token: ${data.error_description || data.error}`);
  saveTokens({ tiktok: { ...data, obtained_at: Date.now() } });
}

async function accessToken() {
  const t = loadTokens().tiktok;
  if (!t?.refresh_token) throw new Error("TikTok not connected — click Connect in the app");
  const ageSec = (Date.now() - (t.obtained_at || 0)) / 1000;
  if (ageSec < (t.expires_in || 86400) - 300) return t.access_token;
  const data = await jsonOrThrow(
    await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_key: process.env.TIKTOK_CLIENT_KEY,
        client_secret: process.env.TIKTOK_CLIENT_SECRET,
        grant_type: "refresh_token",
        refresh_token: t.refresh_token,
      }),
    }),
    "TikTok refresh"
  );
  if (data.error) throw new Error(`TikTok refresh: ${data.error_description || data.error}`);
  saveTokens({ tiktok: { ...data, obtained_at: Date.now() } });
  return data.access_token;
}

export async function tiktokCreatorInfo() {
  return creatorInfo(await accessToken());
}

async function creatorInfo(token) {
  const r = await jsonOrThrow(
    await fetch(`${API}/post/publish/creator_info/query/`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
      body: "{}",
    }),
    "TikTok creator_info"
  );
  if (r.error?.code && r.error.code !== "ok") throw new Error(`TikTok creator_info: ${r.error.message}`);
  return r.data;
}

export async function postTikTok({ filePath, caption, onProgress, options = {} }) {
  const token = await accessToken();
  const mode = (options.mode || process.env.TIKTOK_MODE || "inbox").toLowerCase();
  const buf = fs.readFileSync(filePath);
  const size = buf.length;

  onProgress("Checking creator settings");
  const info = await creatorInfo(token);
  if (info.max_video_post_duration_sec && options.durationSec && options.durationSec > info.max_video_post_duration_sec) {
    throw new Error(`This account can post videos up to ${info.max_video_post_duration_sec}s; yours is ${Math.round(options.durationSec)}s`);
  }

  // Chunking rules (TikTok): files up to 64 MB go as ONE chunk whose chunk_size equals the file size.
  // Larger files use 64 MB chunks; total_chunk_count = floor(size / chunk); the last chunk absorbs the remainder.
  const MAX_CHUNK = 64 * 1024 * 1024;
  const chunkSize = size <= MAX_CHUNK ? size : MAX_CHUNK;
  const totalChunks = size <= MAX_CHUNK ? 1 : Math.floor(size / MAX_CHUNK);
  console.log(`[tiktok] ${(size / 1048576).toFixed(1)} MB → ${totalChunks} chunk(s) of ${(chunkSize / 1048576).toFixed(1)} MB`);

  const source_info = { source: "FILE_UPLOAD", video_size: size, chunk_size: chunkSize, total_chunk_count: totalChunks };
  let initUrl, body;
  if (mode === "direct") {
    initUrl = `${API}/post/publish/video/init/`;
    body = {
      post_info: {
        title: (caption || "").slice(0, 2200),
        // must be one of info.privacy_level_options; unaudited apps are forced to SELF_ONLY anyway
        privacy_level: options.privacy && info.privacy_level_options?.includes(options.privacy) ? options.privacy : (info.privacy_level_options?.[0] || "SELF_ONLY"),
        disable_comment: options.comments === false || info.comment_disabled === true,
        disable_duet: options.duet === false || info.duet_disabled === true,
        disable_stitch: options.stitch === false || info.stitch_disabled === true,
        video_cover_timestamp_ms: Number.isFinite(options.coverMs) ? Math.round(options.coverMs) : 1000,
        brand_content_toggle: options.brandedContent === true,
        brand_organic_toggle: options.yourBrand === true,
        is_aigc: options.aiGenerated === true,
      },
      source_info,
    };
  } else {
    initUrl = `${API}/post/publish/inbox/video/init/`;
    body = { source_info };
  }

  onProgress(mode === "direct" ? "Initializing private post" : "Initializing inbox upload");
  const init = await jsonOrThrow(
    await fetch(initUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify(body),
    }),
    "TikTok init"
  );
  if (init.error?.code && init.error.code !== "ok") throw new Error(`TikTok init: ${init.error.code} — ${init.error.message}`);
  const { publish_id, upload_url } = init.data;

  onProgress("Uploading video");
  let offset = 0;
  for (let i = 0; i < totalChunks; i++) {
    const isLast = i === totalChunks - 1;
    const end = isLast ? size : offset + chunkSize;
    const part = buf.subarray(offset, end);
    const res = await fetch(upload_url, {
      method: "PUT",
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(part.length),
        "Content-Range": `bytes ${offset}-${end - 1}/${size}`,
      },
      body: part,
    });
    if (!(res.status === 206 || res.status === 201 || res.ok)) {
      throw new Error(`TikTok upload chunk ${i + 1}: HTTP ${res.status} ${await res.text()}`);
    }
    offset = end;
    if (totalChunks > 1) onProgress(`Uploading video (${i + 1}/${totalChunks})`);
  }

  onProgress("Waiting for TikTok to process");
  for (let i = 0; i < 60; i++) {
    const s = await jsonOrThrow(
      await fetch(`${API}/post/publish/status/fetch/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ publish_id }),
      }),
      "TikTok status"
    );
    const st = s.data?.status;
    if (st === "PUBLISH_COMPLETE" || st === "SEND_TO_USER_INBOX") {
      return mode === "direct"
        ? {
            id: publish_id,
            url: `https://www.tiktok.com/@${info.creator_username}`,
            note: "Posted as private (SELF_ONLY). Open it in TikTok and change who can watch to Everyone.",
          }
        : {
            id: publish_id,
            url: null,
            note: "Sent to your TikTok inbox. Open the TikTok app → Inbox → paste the caption → Post (within 24h).",
            copyCaption: true,
          };
    }
    if (st === "FAILED") throw new Error(`TikTok failed: ${s.data?.fail_reason || "unknown"}`);
    await sleep(5000);
  }
  return { id: publish_id, url: null, note: "Uploaded; TikTok still processing" };
}
