#!/usr/bin/env node
// Crosspost CLI — the terminal front door. Same core as the web UI (lib/crosspost.js).
//
//   node cli.js video.mp4 --caption "first line is the YouTube title" [--to instagram,tiktok] [--caption-file caption.txt]
//   node cli.js --status
//
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./lib/http.js";
import { PLATFORMS, status } from "./lib/platforms.js";
import { crosspost } from "./lib/crosspost.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(__dirname, ".env"));

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const has = (name) => args.includes(name);
const C = { dim: "\x1b[2m", green: "\x1b[32m", red: "\x1b[31m", bold: "\x1b[1m", reset: "\x1b[0m" };

if (has("--status") || has("-s")) {
  for (const [k, st] of Object.entries(status())) {
    const mark = st.connected ? `${C.green}●${C.reset}` : st.configured ? `${C.dim}○${C.reset}` : `${C.dim}·${C.reset}`;
    const state = st.connected ? "connected" : st.configured ? (st.canConnect ? "run the server and click Connect" : "needs credentials in .env") : "not set up";
    console.log(` ${mark} ${st.name.padEnd(16)} ${C.dim}${state}${C.reset}`);
  }
  process.exit(0);
}

const file = args.find((a) => !a.startsWith("-") && fs.existsSync(a));
if (!file || has("--help") || has("-h")) {
  console.log(`
  ${C.bold}crosspost${C.reset} — post one video to Instagram Reels, Facebook Reels, TikTok and YouTube Shorts

  node cli.js <video.mp4> --caption "text"            post to every connected platform
  node cli.js <video.mp4> --caption-file caption.txt  caption from a file (multi-line)
  node cli.js <video.mp4> ... --to instagram,tiktok   only some platforms
  node cli.js <video.mp4> ... --options opts.json     per-platform options, e.g. {"youtube":{"privacy":"unlisted"},"tiktok":{"mode":"direct"}}
  node cli.js --status                                show what's connected

  Platforms: ${PLATFORMS.map((p) => p.key).join(", ")}
`);
  process.exit(file ? 0 : 1);
}

let caption = flag("--caption") ?? "";
if (flag("--caption-file")) caption = fs.readFileSync(flag("--caption-file"), "utf8");
const st = status();
const wanted = flag("--to") ? flag("--to").split(",").map((s) => s.trim()) : Object.keys(st).filter((k) => st[k].connected);
const unknown = wanted.filter((k) => !st[k]);
if (unknown.length) { console.error(`Unknown platform(s): ${unknown.join(", ")}`); process.exit(1); }
const notConnected = wanted.filter((k) => !st[k].connected);
if (notConnected.length) console.error(`${C.red}Skipping (not connected):${C.reset} ${notConnected.map((k) => st[k].name).join(", ")}`);
const platforms = wanted.filter((k) => st[k].connected);
if (!platforms.length) { console.error("Nothing to post to. Run `node cli.js --status`."); process.exit(1); }

console.log(`\n${C.bold}${path.basename(file)}${C.reset} → ${platforms.map((k) => st[k].name).join(", ")}\n`);

let options = {};
if (flag("--options")) options = JSON.parse(fs.readFileSync(flag("--options"), "utf8"));

const results = await crosspost({
  filePath: file, caption, platforms, options,
  onUpdate: (k, r) => {
    const name = st[k].name.padEnd(16);
    if (r.state === "done") console.log(` ${C.green}✓${C.reset} ${name} ${r.note}${r.url ? `  ${C.dim}${r.url}${C.reset}` : ""}`);
    else if (r.state === "error") console.log(` ${C.red}✕${C.reset} ${name} ${r.error}`);
    else console.log(` ${C.dim}… ${name} ${r.step}${C.reset}`);
  },
});

const failed = Object.values(results).filter((r) => r.state === "error").length;
if (Object.values(results).some((r) => r.copyCaption)) console.log(`\n${C.dim}TikTok: open the app → Inbox → paste your caption → Post.${C.reset}`);
process.exit(failed ? 1 : 0);
