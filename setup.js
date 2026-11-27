#!/usr/bin/env node
// First-run helper: checks Node, creates .env from the example, and tells you exactly what each
// platform still needs. Safe to run any time:  npm run setup
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./lib/http.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const C = { dim: "\x1b[2m", green: "\x1b[32m", yellow: "\x1b[33m", red: "\x1b[31m", bold: "\x1b[1m", reset: "\x1b[0m" };
const ok = (s) => console.log(` ${C.green}✓${C.reset} ${s}`);
const todo = (s) => console.log(` ${C.yellow}○${C.reset} ${s}`);
const bad = (s) => console.log(` ${C.red}✕${C.reset} ${s}`);

console.log(`\n${C.bold}Crosspost setup${C.reset}\n`);

// 1. Node version (needs built-in fetch)
const major = Number(process.versions.node.split(".")[0]);
if (major >= 18) ok(`Node ${process.versions.node}`); else { bad(`Node ${process.versions.node} — need 18 or newer (nodejs.org)`); process.exit(1); }

// 1b. helper tools (each unlocks a feature; none are required to post a video)
import { spawnSync } from "node:child_process";
const has = (bin) => spawnSync(bin, [bin === "ffmpeg" ? "-version" : "--version"], { stdio: "ignore" }).status === 0;
for (const [bin, why] of [["ffmpeg", "images → video (Slides, TikTok photo posts)"], ["cloudflared", "TikTok sign-in and Instagram trial reels"], ["yt-dlp", "optional: TikTok sound fallback"]]) {
  has(bin) ? ok(`${bin} — ${why}`) : todo(`${bin} not installed — ${why}.  brew install ${bin}  (or: brew bundle)`);
}

// 2. .env
const envPath = path.join(__dirname, ".env");
if (!fs.existsSync(envPath)) { fs.copyFileSync(path.join(__dirname, ".env.example"), envPath); ok("Created .env from .env.example"); } else ok(".env exists");
loadEnv(envPath);

// 3. per-platform readiness (imported after .env is loaded)
const { status } = await import("./lib/platforms.js");
const st = status();
const env = (k) => Boolean(process.env[k]);
console.log(`\n${C.bold}Platforms${C.reset}  ${C.dim}(README has the click-by-click for each)${C.reset}\n`);

// Meta
if (st.instagram.connected || st.facebook.connected) ok(`Instagram + Facebook — connected${st.instagram.connected && !st.facebook.connected ? " (Instagram only)" : ""}`);
else if (env("META_APP_ID") && env("META_APP_SECRET")) todo("Instagram + Facebook — app keys present. Start the server and click Connect next to Instagram.");
else if (env("META_PAGE_TOKEN")) todo("Instagram + Facebook — page token present but IG_USER_ID / FB_PAGE_ID missing. Start the server, open /api/meta/discover, copy the ids into .env.");
else todo("Instagram + Facebook — add META_APP_ID + META_APP_SECRET (Connect button) or META_PAGE_TOKEN + ids (manual). README → Meta setup.");

// TikTok
if (st.tiktok.connected) ok("TikTok — connected");
else if (env("TIKTOK_CLIENT_KEY") && env("TIKTOK_CLIENT_SECRET")) todo("TikTok — keys present. Run an HTTPS tunnel, set BASE_URL to it, start the server, click Connect. README → TikTok setup.");
else todo("TikTok — add TIKTOK_CLIENT_KEY + TIKTOK_CLIENT_SECRET from a TikTok developer app (sandbox is fine). README → TikTok setup.");

// YouTube
if (st.youtube.connected) ok("YouTube Shorts — connected");
else if (env("YT_CLIENT_ID") && env("YT_CLIENT_SECRET")) todo("YouTube Shorts — keys present. Start the server and click Connect.");
else todo("YouTube Shorts — add YT_CLIENT_ID + YT_CLIENT_SECRET from a Google Cloud OAuth client. README → YouTube setup.");

const connected = Object.values(st).filter((s) => s.connected).length;
console.log(`\n${connected ? `${C.green}${connected} of 4 connected.${C.reset}` : `${C.dim}Nothing connected yet — that's normal on a fresh clone.${C.reset}`}`);
console.log(`\nNext:  ${C.bold}npm start${C.reset}  → http://localhost:${process.env.PORT || 3000}     or     ${C.bold}node cli.js --status${C.reset}\n`);
