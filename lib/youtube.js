// YouTube Shorts via the Data API v3 (raw REST, no SDK). A vertical video ≤ 3 min uploaded normally becomes a Short.
import fs from "node:fs";
import { firstLine, jsonOrThrow, loadTokens, saveTokens } from "./util.js";

const SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export function youtubeConfigured() {
  return Boolean(process.env.YT_CLIENT_ID && process.env.YT_CLIENT_SECRET);
}
export function youtubeConnected() {
  return Boolean(loadTokens().youtube?.refresh_token);
}

export function youtubeAuthUrl(baseUrl) {
  const p = new URLSearchParams({
    client_id: process.env.YT_CLIENT_ID,
    redirect_uri: `${baseUrl}/auth/youtube/callback`,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export async function youtubeExchangeCode(code, baseUrl) {
  const data = await jsonOrThrow(
    await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: process.env.YT_CLIENT_ID,
        client_secret: process.env.YT_CLIENT_SECRET,
        redirect_uri: `${baseUrl}/auth/youtube/callback`,
        grant_type: "authorization_code",
      }),
    }),
    "YouTube token"
  );
  const prev = loadTokens().youtube || {};
  saveTokens({ youtube: { ...prev, ...data, obtained_at: Date.now() } });
}

async function accessToken() {
  const t = loadTokens().youtube;
  if (!t?.refresh_token) throw new Error("YouTube not connected — click Connect in the app");
  const ageSec = (Date.now() - (t.obtained_at || 0)) / 1000;
  if (t.access_token && ageSec < (t.expires_in || 3600) - 120) return t.access_token;
  const data = await jsonOrThrow(
    await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.YT_CLIENT_ID,
        client_secret: process.env.YT_CLIENT_SECRET,
        refresh_token: t.refresh_token,
        grant_type: "refresh_token",
      }),
    }),
    "YouTube refresh"
  );
  saveTokens({ youtube: { ...t, ...data, obtained_at: Date.now() } });
  return data.access_token;
}

export async function postYouTubeShort({ filePath, caption, onProgress, options = {} }) {
  const token = await accessToken();
  const privacy = (options.privacy || process.env.YT_PRIVACY || "private").toLowerCase();
  // hashtags in the caption become tags unless the user supplied their own
  const tags = options.tags?.length ? options.tags : [...(caption || "").matchAll(/#(\w+)/g)].map((m) => m[1]).slice(0, 30);
  const size = fs.statSync(filePath).size;

  onProgress("Starting YouTube upload");
  const meta = {
    snippet: { title: firstLine(caption, 100), description: (caption || "").slice(0, 5000), categoryId: "22", tags },
    status: {
      privacyStatus: privacy,
      selfDeclaredMadeForKids: options.madeForKids === true,
      containsSyntheticMedia: options.aiGenerated === true,
    },
  };
  const notify = options.notifySubscribers === true ? "true" : "false";
  const init = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=${notify}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/*",
        "X-Upload-Content-Length": String(size),
      },
      body: JSON.stringify(meta),
    }
  );
  if (!init.ok) throw new Error(`YouTube init: HTTP ${init.status} — ${(await init.text()).slice(0, 300)}`);
  const uploadUrl = init.headers.get("location");
  if (!uploadUrl) throw new Error("YouTube init: no upload URL returned");

  onProgress("Uploading to YouTube");
  const res = await jsonOrThrow(
    await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "video/*", "Content-Length": String(size) },
      body: fs.readFileSync(filePath),
    }),
    "YouTube upload"
  );

  const id = res.id;
  let coverNote = "";
  if (options.coverPath && fs.existsSync(options.coverPath)) {
    onProgress("Setting cover");
    const r = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${id}`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "image/jpeg" }, body: fs.readFileSync(options.coverPath),
    });
    if (!r.ok) { const e = await r.json().catch(() => ({})); coverNote = ` Cover not set: ${e.error?.message || r.status}`; if (/phone|verif/i.test(coverNote)) coverNote += " (YouTube requires a phone-verified channel for custom thumbnails)"; }
  }
  return {
    id,
    url: `https://youtube.com/shorts/${id}`,
    note:
      privacy === "public"
        ? "Live on YouTube (if your project passed the audit; otherwise it was forced private)"
        : `Uploaded as ${privacy}. Open YouTube Studio → set visibility to Public.${coverNote}`,
  };
}
