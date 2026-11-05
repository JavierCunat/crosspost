// Crosspost web server — the browser front door. Zero dependencies, Node 18+.
// All posting logic lives in lib/crosspost.js; this file only does HTTP, auth redirects and job bookkeeping.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { loadEnv, json, serveStatic, parseMultipart } from "./lib/http.js";
import { AUTH, status } from "./lib/platforms.js";
import { crosspost } from "./lib/crosspost.js";
import { discoverMetaIds } from "./lib/meta.js";
import { tiktokCreatorInfo } from "./lib/tiktok.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(__dirname, ".env"));

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const UPLOAD_DIR = path.join(__dirname, "uploads");
const PUBLIC_DIR = path.join(__dirname, "public");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const jobs = new Map();
const redirect = (res, to) => { res.writeHead(302, { Location: to }); res.end(); };

async function handle(req, res) {
  const url = new URL(req.url, BASE_URL);
  const p = url.pathname;

  // ---------- status ----------
  if (req.method === "GET" && p === "/api/status") return json(res, 200, { baseUrl: BASE_URL, platforms: status() });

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
      return redirect(res, `/?connected=${m[1]}`);
    } catch (e) {
      res.writeHead(400); return res.end(`${provider.label} sign-in failed: ${e.message}`);
    }
  }

  // ---------- post ----------
  if (req.method === "POST" && p === "/api/post") {
    let form;
    try { form = await parseMultipart(req, UPLOAD_DIR); } catch (e) { return json(res, 400, { error: e.message }); }
    const file = form.files.video;
    if (!file || !file.size) return json(res, 400, { error: "No video uploaded" });
    let platforms = [], options = {};
    try { platforms = JSON.parse(form.fields.platforms || "[]"); } catch {}
    try { options = JSON.parse(form.fields.options || "{}"); } catch {}
    if (!platforms.length) { fs.unlink(file.path, () => {}); return json(res, 400, { error: "No platforms selected" }); }

    const id = crypto.randomUUID();
    const job = { id, createdAt: Date.now(), file: file.filename, caption: form.fields.caption || "", options, results: {} };
    jobs.set(id, job);
    json(res, 200, { id });

    crosspost({
      filePath: file.path, caption: job.caption, platforms, options, baseUrl: BASE_URL,
      onUpdate: (k, r) => { job.results[k] = r; if (r.state === "error") console.error(`[${k}]`, r.error); },
    })
      .catch((e) => { job.error = e.message; })
      .finally(() => { job.finishedAt = Date.now(); fs.unlink(file.path, () => {}); });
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
