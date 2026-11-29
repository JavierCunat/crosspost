// Expose one local file at a temporary public HTTPS URL, for APIs that insist on fetching media from a URL
// (Instagram trial reels). Uses a cloudflared "quick tunnel": no account, no config, lives only for the call.
import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { log } from "./util.js";

export function cloudflaredAvailable() {
  return spawnSync("cloudflared", ["--version"], { stdio: "ignore" }).status === 0;
}

// Resolves { url, close }. `url` serves `filePath` until close() is called.
export async function publishFile(filePath, { contentType = "video/mp4", timeoutMs = 30000, onProgress = () => {} } = {}) {
  if (!cloudflaredAvailable()) throw new Error("This needs cloudflared (brew install cloudflared) so Instagram can fetch the video from a temporary public link");
  const token = crypto.randomBytes(16).toString("hex");
  const size = fs.statSync(filePath).size;

  // a throwaway server that serves exactly one file at one secret path
  const srv = http.createServer((req, res) => {
    if (req.url !== `/${token}.mp4`) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": contentType, "Content-Length": size, "Accept-Ranges": "none" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;

  onProgress("Opening temporary public link");
  const proc = spawn("cloudflared", ["tunnel", "--url", `http://127.0.0.1:${port}`, "--no-autoupdate"], { stdio: ["ignore", "pipe", "pipe"] });
  const close = () => { try { proc.kill(); } catch {} srv.close(); };

  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { close(); reject(new Error("cloudflared didn't come up in time")); }, timeoutMs);
    const onData = (d) => { const m = String(d).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/); if (m) { clearTimeout(timer); resolve(m[0]); } };
    proc.stdout.on("data", onData); proc.stderr.on("data", onData);
    proc.on("exit", (code) => { clearTimeout(timer); reject(new Error(`cloudflared exited (${code})`)); });
  });

  // the edge takes a moment to route a brand-new hostname; wait until it answers
  for (let i = 0; i < 20; i++) {
    try { const r = await fetch(`${url}/${token}.mp4`, { method: "HEAD" }); if (r.ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 1500));
  }
  log("tunnel", `Serving the file at ${url} (closes when the platform is done)`);
  return { url: `${url}/${token}.mp4`, close: () => { close(); log("tunnel", "Closed"); } };
}
