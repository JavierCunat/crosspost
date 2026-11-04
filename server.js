// Crosspost — zero-dependency local server. Node 18+ (uses built-in fetch). Run: node server.js
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { loadEnv, json, serveStatic, parseMultipart } from "./lib/http.js";
import { metaConfigured, discoverMetaIds, postInstagramReel, postFacebookReel } from "./lib/meta.js";
import { tiktokConfigured, tiktokConnected, tiktokAuthUrl, tiktokExchangeCode, postTikTok } from "./lib/tiktok.js";
import { youtubeConfigured, youtubeConnected, youtubeAuthUrl, youtubeExchangeCode, postYouTubeShort } from "./lib/youtube.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(__dirname, ".env"));

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const UPLOAD_DIR = path.join(__dirname, "uploads");
const PUBLIC_DIR = path.join(__dirname, "public");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const PUBLISHERS = { instagram: postInstagramReel, facebook: postFacebookReel, tiktok: postTikTok, youtube: postYouTubeShort };
const jobs = new Map();

function status() {
  const meta = metaConfigured();
  return {
    baseUrl: BASE_URL,
    platforms: {
      instagram: { configured: meta && Boolean(process.env.IG_USER_ID), connected: meta && Boolean(process.env.IG_USER_ID) },
      facebook: { configured: meta && Boolean(process.env.FB_PAGE_ID), connected: meta && Boolean(process.env.FB_PAGE_ID) },
      tiktok: { configured: tiktokConfigured(), connected: tiktokConnected(), mode: process.env.TIKTOK_MODE || "inbox" },
      youtube: { configured: youtubeConfigured(), connected: youtubeConnected(), privacy: process.env.YT_PRIVACY || "private" },
    },
  };
}

function redirect(res, to) { res.writeHead(302, { Location: to }); res.end(); }

async function handle(req, res) {
  const url = new URL(req.url, BASE_URL);
  const p = url.pathname;

  if (req.method === "GET" && p === "/api/status") return json(res, 200, status());

  if (req.method === "GET" && p === "/api/meta/discover") {
    try { return json(res, 200, await discoverMetaIds()); } catch (e) { return json(res, 400, { error: e.message }); }
  }

  if (req.method === "GET" && p === "/auth/tiktok") return redirect(res, tiktokAuthUrl(BASE_URL));
  if (req.method === "GET" && p === "/auth/tiktok/callback") {
    try {
      if (url.searchParams.get("error")) throw new Error(url.searchParams.get("error_description") || url.searchParams.get("error"));
      await tiktokExchangeCode(url.searchParams.get("code"), BASE_URL);
      return redirect(res, "/?connected=tiktok");
    } catch (e) { res.writeHead(400); return res.end(`TikTok auth failed: ${e.message}`); }
  }

  if (req.method === "GET" && p === "/auth/youtube") return redirect(res, youtubeAuthUrl(BASE_URL));
  if (req.method === "GET" && p === "/auth/youtube/callback") {
    try {
      await youtubeExchangeCode(url.searchParams.get("code"), BASE_URL);
      return redirect(res, "/?connected=youtube");
    } catch (e) { res.writeHead(400); return res.end(`YouTube auth failed: ${e.message}`); }
  }

  if (req.method === "POST" && p === "/api/post") {
    let form;
    try { form = await parseMultipart(req, UPLOAD_DIR); } catch (e) { return json(res, 400, { error: e.message }); }
    const file = form.files.video;
    if (!file || !file.size) return json(res, 400, { error: "No video uploaded" });
    const caption = form.fields.caption || "";
    let platforms = [];
    try { platforms = JSON.parse(form.fields.platforms || "[]"); } catch {}
    platforms = platforms.filter((k) => PUBLISHERS[k]);
    if (!platforms.length) { fs.unlink(file.path, () => {}); return json(res, 400, { error: "No platforms selected" }); }

    const id = crypto.randomUUID();
    const job = { id, createdAt: Date.now(), file: file.filename, caption, results: Object.fromEntries(platforms.map((k) => [k, { state: "queued", step: "Queued" }])) };
    jobs.set(id, job);
    json(res, 200, { id });

    Promise.allSettled(
      platforms.map(async (k) => {
        const r = job.results[k];
        r.state = "running";
        try {
          const out = await PUBLISHERS[k]({ filePath: file.path, caption, baseUrl: BASE_URL, onProgress: (step) => { r.step = step; } });
          Object.assign(r, out, { state: "done", step: "Done" });
        } catch (e) {
          r.state = "error"; r.step = "Failed"; r.error = e.message;
          console.error(`[${k}]`, e.message);
        }
      })
    ).then(() => { job.finishedAt = Date.now(); fs.unlink(file.path, () => {}); });
    return;
  }

  if (req.method === "GET" && p.startsWith("/api/jobs/")) {
    const job = jobs.get(p.slice("/api/jobs/".length));
    return job ? json(res, 200, job) : json(res, 404, { error: "Unknown job" });
  }

  if (req.method === "GET") return serveStatic(res, PUBLIC_DIR, p);
  res.writeHead(405); res.end();
}

http.createServer((req, res) => {
  handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) json(res, 500, { error: e.message }); });
}).listen(PORT, () => console.log(`\n  Crosspost running at ${BASE_URL}\n`));
