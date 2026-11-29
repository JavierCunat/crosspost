// Crosspost web server — the browser front door. Zero dependencies, Node 18+.
// All posting logic lives in lib/crosspost.js; this file only does HTTP, auth redirects and job bookkeeping.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import os from "node:os";

import { loadEnv, json, serveStatic, parseMultipart } from "./lib/http.js";
import { log, logError, DEBUG } from "./lib/util.js";
import { AUTH, status } from "./lib/platforms.js";
import { crosspost } from "./lib/crosspost.js";
import { discoverMetaIds } from "./lib/meta.js";
import { tiktokCreatorInfo } from "./lib/tiktok.js";
import { captionConfigured, writeCaption } from "./lib/caption.js";
import { ffmpegAvailable, makeSlideshow, tiktokPhotoPost, downloadImages, downloadFile, ytdlpAudio } from "./lib/slides.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(__dirname, ".env"));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "127.0.0.1"; // set HOST=0.0.0.0 to reach the app from your phone on the same Wi-Fi
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const UPLOAD_DIR = path.join(__dirname, "uploads");
const PUBLIC_DIR = path.join(__dirname, "public");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const jobs = new Map();
const slideshows = new Map(); // id -> { path, durationSec }
const redirect = (res, to) => { res.writeHead(302, { Location: to }); res.end(); };

async function handle(req, res) {
  const url = new URL(req.url, BASE_URL);
  const p = url.pathname;

  // ---------- status ----------
  if (req.method === "GET" && p === "/api/status") return json(res, 200, { baseUrl: BASE_URL, platforms: status(), caption: captionConfigured(), ffmpeg: ffmpegAvailable() });

  if (req.method === "GET" && p === "/api/tiktok/creator-info") {
    try { return json(res, 200, await tiktokCreatorInfo()); } catch (e) { return json(res, 400, { error: e.message }); }
  }

  if (req.method === "GET" && p === "/api/meta/discover") {
    try { return json(res, 200, await discoverMetaIds()); } catch (e) { return json(res, 400, { error: e.message }); }
  }

  // ---------- generic OAuth: /auth/<provider> and /auth/<provider>/callback ----------
  const m = p.match(/^\/auth\/([a-z]+)(\/callback)?$/);
  if (req.method === "GET" && m) {
    const provider = AUTH[m[1]];
    if (!provider) return json(res, 404, { error: `Unknown auth provider "${m[1]}"` });
    if (!provider.configured()) { res.writeHead(400); return res.end(`${provider.label} is not configured. Add its client id/secret to .env (see README).`); }
    if (!m[2]) return redirect(res, provider.authUrl(BASE_URL));
    try {
      if (url.searchParams.get("error")) throw new Error(url.searchParams.get("error_description") || url.searchParams.get("error"));
      await provider.exchangeCode(url.searchParams.get("code"), BASE_URL);
      log(m[1], "Connected");
      return redirect(res, `/?connected=${m[1]}`);
    } catch (e) {
      logError(m[1], `Sign-in failed: ${e.message}`);
      res.writeHead(400); return res.end(`${provider.label} sign-in failed: ${e.message}`);
    }
  }

  if (req.method === "POST" && p === "/api/caption") {
    let body = ""; for await (const chunk of req) body += chunk;
    try {
      const { brief, current, tone } = JSON.parse(body || "{}");
      if (!brief || !brief.trim()) return json(res, 400, { error: "Tell me what the video is about first." });
      return json(res, 200, { caption: await writeCaption({ brief, current, tone }) });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }

  // ---------- slides -> video ----------
  if (req.method === "POST" && p === "/api/slides") {
    if (!ffmpegAvailable()) return json(res, 400, { error: "ffmpeg is not installed. On a Mac: brew install ffmpeg, then restart Crosspost." });
    let form;
    try { form = await parseMultipart(req, UPLOAD_DIR); } catch (e) { return json(res, 400, { error: e.message }); }
    let images = Object.keys(form.files).filter((k) => /^img\d+$/.test(k)).sort((a, b) => Number(a.slice(3)) - Number(b.slice(3))).map((k) => form.files[k].path);
    const temp = [...images]; if (form.files.audio?.path) temp.push(form.files.audio.path);
    const cleanup = () => temp.forEach((f) => fs.unlink(f, () => {}));
    const id = crypto.randomUUID(), outPath = path.join(UPLOAD_DIR, `slides-${id}.mp4`);
    try {
      let audioPath = form.files.audio?.size ? form.files.audio.path : null;
      if (form.fields.tiktok) {
        const post = await tiktokPhotoPost(form.fields.tiktok);
        let order = []; try { order = JSON.parse(form.fields.order || "[]"); } catch {}
        const urls = order.length ? order.map((i) => post.images[i]).filter(Boolean) : post.images;
        images = await downloadImages(urls, UPLOAD_DIR); temp.push(...images);
        if (form.fields.sound === "tiktok") {
          const dest = path.join(UPLOAD_DIR, `tt-${Date.now()}-audio`);
          if (post.music?.url) audioPath = await downloadFile(post.music.url, `${dest}.mp3`);
          else if (post.music?.ytdlp) audioPath = await ytdlpAudio(post.music.ytdlp, dest);
          if (audioPath) temp.push(audioPath);
        }
      }
      if (!images.length) { cleanup(); return json(res, 400, { error: "No images" }); }
      log("slides", `Rendering ${images.length} slides, ${form.fields.seconds || 3}s each, ${form.fields.transition || "slide"}${audioPath ? ", with audio" : ""}`);
      const r = await makeSlideshow({ images, seconds: Number(form.fields.seconds) || 3, transition: form.fields.transition || "slide", audioPath, outPath });
      log("slides", `Done: ${r.durationSec.toFixed(1)}s video`);
      slideshows.set(id, r); cleanup();
      setTimeout(() => { slideshows.delete(id); fs.unlink(outPath, () => {}); }, 60 * 60 * 1000); // keep for an hour
      return json(res, 200, { id, url: `/api/slides/${id}.mp4`, durationSec: r.durationSec });
    } catch (e) { cleanup(); return json(res, 500, { error: e.message }); }
  }
  // look up a TikTok photo post: { url } -> { id, caption, images: [urls], music }
  if (req.method === "POST" && p === "/api/tiktok/post") {
    let body = ""; for await (const chunk of req) body += chunk;
    try { const { url } = JSON.parse(body || "{}"); log("tiktok", `Looking up ${url}`); const post = await tiktokPhotoPost(url); log("tiktok", `${post.images.length} slides, sound: ${post.music ? `${post.music.title}${post.music.url ? "" : " (no audio)"}` : "none"}`); return json(res, 200, post); }
    catch (e) { logError("tiktok", `Lookup failed: ${e.message}`); return json(res, 400, { error: e.message }); }
  }
  if (req.method === "GET" && p.startsWith("/api/slides/")) {
    const s = slideshows.get(p.slice("/api/slides/".length).replace(/\.mp4$/, ""));
    if (!s || !fs.existsSync(s.path)) return json(res, 404, { error: "Unknown slideshow" });
    res.writeHead(200, { "Content-Type": "video/mp4", "Content-Length": fs.statSync(s.path).size, "Cache-Control": "no-store" });
    return fs.createReadStream(s.path).pipe(res);
  }

  // ---------- post ----------
  if (req.method === "POST" && p === "/api/post") {
    let form;
    try { form = await parseMultipart(req, UPLOAD_DIR); } catch (e) { return json(res, 400, { error: e.message }); }
    const file = form.files.video, coverFile = form.files.cover;
    if (!file || !file.size) return json(res, 400, { error: "No video uploaded" });
    let platforms = [], options = {};
    try { platforms = JSON.parse(form.fields.platforms || "[]"); } catch {}
    try { options = JSON.parse(form.fields.options || "{}"); } catch {}
    // coverPath is set only from the uploaded cover file, never from the client's options
    options.all = { ...(options.all || {}), coverPath: coverFile?.size ? coverFile.path : undefined };
    if (!platforms.length) { fs.unlink(file.path, () => {}); return json(res, 400, { error: "No platforms selected" }); }

    const id = crypto.randomUUID();
    const job = { id, createdAt: Date.now(), file: file.filename, caption: form.fields.caption || "", options, results: {} };
    jobs.set(id, job);
    json(res, 200, { id });

    crosspost({
      filePath: file.path, caption: job.caption, platforms, options, baseUrl: BASE_URL,
      onUpdate: (k, r) => { job.results[k] = r; },
    })
      .catch((e) => { job.error = e.message; })
      .finally(() => { job.finishedAt = Date.now(); fs.unlink(file.path, () => {}); if (coverFile?.path) fs.unlink(coverFile.path, () => {}); });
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
}).listen(PORT, HOST, () => {
  const lan = HOST === "0.0.0.0" ? Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address : null;
  console.log(`\n  Crosspost running at ${BASE_URL}${lan ? `\n  On your phone (same Wi-Fi): http://${lan}:${PORT}` : ""}${DEBUG ? "\n  DEBUG on: every API response is printed" : "\n  Each post's steps are printed here. DEBUG=1 for full API responses."}\n`);
});
