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

export async function postTikTok({ filePath, caption, onProgress }) {
  const token = await accessToken();
  const mode = (process.env.TIKTOK_MODE || "inbox").toLowerCase();
  const buf = fs.readFileSync(filePath);
  const size = buf.length;

  onProgress("Checking creator settings");
  const info = await creatorInfo(token);

  // Chunking rules: each chunk 5–64 MB, except a single final chunk may be smaller; ≤5MB files go in one chunk.
  const CHUNK = 10 * 1024 * 1024;
  const totalChunks = size <= CHUNK ? 1 : Math.floor(size / CHUNK); // last chunk absorbs the remainder
  const chunkSize = size <= CHUNK ? size : CHUNK;

  const source_info = { source: "FILE_UPLOAD", video_size: size, chunk_size: chunkSize, total_chunk_count: totalChunks };
  let initUrl, body;
  if (mode === "direct") {
    initUrl = `${API}/post/publish/video/init/`;
    body = {
      post_info: {
        title: (caption || "").slice(0, 2200),
        privacy_level: "SELF_ONLY",
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
        video_cover_timestamp_ms: 1000,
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
