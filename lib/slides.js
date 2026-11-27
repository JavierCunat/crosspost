// Turn a set of still images into a vertical video (TikTok-slides → Reels). Needs ffmpeg on PATH.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

let cached = null;
export function ffmpegAvailable() {
  if (cached === null) cached = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;
  return cached;
}

// images: [path, ...] in order. seconds: time each image is on screen. transition: "slide" | "fade" | "cut".
export function makeSlideshow({ images, seconds = 3, transition = "slide", transitionSec = 0.45, width = 1080, height = 1920, audioPath = null, outPath, onProgress = () => {} }) {
  if (!images.length) throw new Error("No images");
  const D = Math.max(0.5, Number(seconds) || 3), T = transition === "cut" ? 0 : Math.min(transitionSec, D / 2);
  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  for (const img of images) args.push("-loop", "1", "-t", String(D), "-i", img);

  // scale each image into a 9:16 frame (letterbox on a blurred copy of itself instead of black bars)
  const fit = images.map((_, i) =>
    `[${i}:v]split[a${i}][b${i}];` +
    `[b${i}]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=40,eq=brightness=-0.08[bg${i}];` +
    `[a${i}]scale=${width}:${height}:force_original_aspect_ratio=decrease[fg${i}];` +
    `[bg${i}][fg${i}]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p,fps=30[v${i}]`
  ).join(";");

  let chain, outLabel;
  if (images.length === 1) { chain = ""; outLabel = "v0"; }
  else if (T === 0) {
    chain = ";" + images.map((_, i) => `[v${i}]`).join("") + `concat=n=${images.length}:v=1:a=0[out]`; outLabel = "out";
  } else {
    const kind = transition === "fade" ? "fade" : "slideleft";
    const parts = []; let prev = "v0";
    for (let k = 1; k < images.length; k++) {
      const label = k === images.length - 1 ? "out" : `x${k}`;
      parts.push(`[${prev}][v${k}]xfade=transition=${kind}:duration=${T}:offset=${(k * (D - T)).toFixed(3)}[${label}]`);
      prev = label;
    }
    chain = ";" + parts.join(";"); outLabel = "out";
  }

  const total = images.length * D - (images.length - 1) * T;
  let graph = fit + chain, maps = ["-map", `[${outLabel}]`], audioArgs = [];
  if (audioPath) {
    // loop the audio if it is shorter than the video, cut it at the video's end, fade the last second
    const ai = images.length;
    args.push("-stream_loop", "-1", "-i", audioPath);
    graph += `;[${ai}:a]atrim=0:${total.toFixed(3)},afade=t=out:st=${Math.max(0, total - 1).toFixed(3)}:d=1,asetpts=PTS-STARTPTS[aout]`;
    maps.push("-map", "[aout]"); audioArgs = ["-c:a", "aac", "-b:a", "192k", "-shortest"];
  }
  args.push("-filter_complex", graph, ...maps, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-r", "30", "-pix_fmt", "yuv420p", ...audioArgs, "-movflags", "+faststart", outPath);

  onProgress(`Rendering ${images.length} slides`);
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", args); let err = "";
    p.stderr.on("data", (d) => { err += d; });
    p.on("error", (e) => reject(new Error(`ffmpeg: ${e.message}`)));
    p.on("close", (code) => code === 0 ? resolve({ path: outPath, durationSec: total }) : reject(new Error(`ffmpeg failed: ${err.trim().split("\n").pop() || code}`)));
  });
}

// ---------- pull the images of a TikTok photo post ----------
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

// TikTok's web APIs answer {} unless the request carries the cookies a browser gets from the first page load (ttwid, msToken).
let jar = {};
function cookieHeader() { return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "); }
function absorbCookies(res) {
  const set = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie")].filter(Boolean);
  for (const c of set) { const m = c.match(/^([^=]+)=([^;]*)/); if (m) jar[m[1]] = m[2]; }
}
async function ttFetch(url, headers = {}) {
  const r = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", ...(cookieHeader() ? { Cookie: cookieHeader() } : {}), ...headers } });
  absorbCookies(r); return r;
}
async function warmCookies(pageUrl) {
  if (jar.ttwid) return;
  try { await ttFetch(pageUrl, { Accept: "text/html" }); } catch {}
  console.log("[tiktok] cookies:", Object.keys(jar).join(", ") || "none");
}

export async function tiktokPhotoPost(url) {
  let u = String(url || "").trim();
  if (!/^https?:\/\/(www\.|vm\.|vt\.|m\.)?tiktok\.com\//i.test(u)) throw new Error("That doesn't look like a TikTok link");
  // short links (vm.tiktok.com/xyz) redirect to the full post URL; follow redirects until we see an id
  let id = u.match(/\/(?:photo|video)\/(\d+)/)?.[1];
  for (let hop = 0; !id && hop < 4; hop++) {
    const r = await fetch(u, { headers: { "User-Agent": UA }, redirect: "manual" });
    const loc = r.headers.get("location"); if (!loc) break;
    u = new URL(loc, u).toString(); id = u.match(/\/(?:photo|video)\/(\d+)/)?.[1];
  }
  if (!id) throw new Error("Couldn't find a post id in that link");

  // The embed player's item endpoint works without a login and returns the photo post's images.
  // It is not an official API and may need updating if TikTok changes it.
  const q = new URLSearchParams({ item_ids: id, language: "en-US", aid: "1284", data_source: "web_core", app_name: "tiktok_web", device_platform: "web_pc", region: "US", priority_region: "US", os: "mac", referer: "", browser_language: "en-US", browser_platform: "MacIntel", browser_name: "Mozilla", browser_version: "5.0", browser_online: "true", app_language: "en", timezone_name: "America/Los_Angeles", is_page_visible: "true", focus_state: "true", is_fullscreen: "false", history_len: "1" });
  await warmCookies(`https://www.tiktok.com/embed/v2/${id}`);
  const res = await ttFetch(`https://www.tiktok.com/player/api/v1/items?${q}`, { Accept: "application/json", Referer: `https://www.tiktok.com/embed/v2/${id}` });
  if (!res.ok) throw new Error(`TikTok returned HTTP ${res.status}`);
  const j = await res.json().catch(() => ({}));
  const item = j.items?.[0];
  if (item) console.log("[tiktok] item keys:", Object.keys(item).join(", "));
  if (!item) throw new Error(j.extra?.fatal_item_ids?.length ? "TikTok says that post isn't available. Is it public?" : "TikTok didn't return the post (it may have changed its player API)");
  const imgs = item.image_post_info?.images || [];
  if (!imgs.length) throw new Error("That post is a video, not a photo post");
  const pick = (im) => (im.display_image?.url_list || im.owner_watermark_image?.url_list || [])[0];
  const mi = item.music_info || item.music || {};
  let music = mi.title ? { id: mi.id_str || String(mi.id || ""), title: mi.title, author: mi.author || mi.authorName || "", original: Boolean(mi.is_original ?? mi.original), url: mi.play_url?.url_list?.[0] || mi.playUrl || null } : null;
  // the player payload carries no audio URL; the music page's detail call does
  if (music && !music.url) {
    // for photo posts the player streams the sound from video_info (an audio-only "video")
    const v = item.video_info || item.video || {};
    console.log("[tiktok] video_info", JSON.stringify(v).slice(0, 500));
    music.url = mi.play_url?.url_list?.[0] || v.url_list?.[0] || v.play_addr?.url_list?.[0] || v.download_addr?.url_list?.[0] || v.play_url?.url_list?.[0] || (typeof v.url === "string" ? v.url : null) || null;
  }
  if (music && !music.url && music.id) {
    try { music = { ...music, ...(await tiktokMusic(music.id)) }; }
    catch (e) { console.log("[tiktok] music detail failed:", e.message); }
  }
  if (music && !music.url && ytdlpAvailable()) music.ytdlp = u; // last resort: let yt-dlp fetch the sound at render time
  return { id, author: item.author_info?.unique_id, caption: item.desc || "", title: item.image_post_info?.title || "", images: imgs.map(pick).filter(Boolean), music };
}

// { url, original, copyrighted, duration } for a TikTok sound, from the endpoint the public music page uses.
export async function tiktokMusic(musicId) {
  const q = new URLSearchParams({ musicId, aid: "1988", app_name: "tiktok_web", device_platform: "web_pc", language: "en", region: "US", os: "mac", browser_language: "en-US", browser_platform: "MacIntel", browser_name: "Mozilla", browser_version: "5.0", browser_online: "true", app_language: "en", screen_width: "1512", screen_height: "982", tz_name: "America/New_York", is_page_visible: "true", focus_state: "true", is_fullscreen: "false", history_len: "1", user_is_login: "false" });
  await warmCookies(`https://www.tiktok.com/music/original-sound-${musicId}`);
  if (jar.msToken) q.set("msToken", jar.msToken);
  const r = await ttFetch(`https://www.tiktok.com/api/music/detail/?${q}`, { Accept: "application/json", Referer: `https://www.tiktok.com/music/original-sound-${musicId}` });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json().catch(() => ({}));
  const m = j.musicInfo?.music;
  console.log("[tiktok] music detail", m ? JSON.stringify({ playUrl: Boolean(m.playUrl), original: m.original, isCopyrighted: m.isCopyrighted, duration: m.duration }) : JSON.stringify(j).slice(0, 300));
  if (!m?.playUrl) throw new Error("no playUrl in music detail");
  // "original" is TikTok's flag for user-uploaded sounds; isCopyrighted / a store match means it is really a licensed song
  const licensed = Boolean(m.isCopyrighted) || Boolean(m.tt2dsp?.tt_to_dsp_song_infos?.length);
  return { url: m.playUrl, original: Boolean(m.original) && !licensed, copyrighted: licensed, duration: m.duration, author: m.authorName || "" };
}

let ytCached = null;
export function ytdlpAvailable() {
  if (ytCached === null) ytCached = spawnSync("yt-dlp", ["--version"], { stdio: "ignore" }).status === 0;
  return ytCached;
}
// yt-dlp knows TikTok's signed endpoints; used only when the plain lookups return no audio
export function ytdlpAudio(postUrl, dest) {
  return new Promise((resolve, reject) => {
    const p = spawn("yt-dlp", ["--no-playlist", "-f", "bestaudio/best", "-o", dest, "--no-part", "--quiet", postUrl]); let err = "";
    p.stderr.on("data", (d) => { err += d; });
    p.on("error", (e) => reject(new Error(`yt-dlp: ${e.message}`)));
    p.on("close", (code) => {
      const found = [dest, ...fs.readdirSync(path.dirname(dest)).filter((f) => f.startsWith(path.basename(dest))).map((f) => path.join(path.dirname(dest), f))].find((f) => fs.existsSync(f));
      code === 0 && found ? resolve(found) : reject(new Error(`yt-dlp failed: ${err.trim().split("\n").pop() || code}`));
    });
  });
}

export async function downloadFile(url, dest) {
  const r = await ttFetch(url, { Referer: "https://www.tiktok.com/" });
  if (!r.ok) throw new Error(`Download failed: HTTP ${r.status}`);
  fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
  return dest;
}

export async function downloadImages(urls, dir) {
  const out = [];
  for (let i = 0; i < urls.length; i++) {
    const r = await fetch(urls[i], { headers: { "User-Agent": UA, Referer: "https://www.tiktok.com/" } });
    if (!r.ok) throw new Error(`Image ${i + 1}: HTTP ${r.status}`);
    const p = path.join(dir, `tt-${Date.now()}-${i}.jpg`);
    fs.writeFileSync(p, Buffer.from(await r.arrayBuffer())); out.push(p);
  }
  return out;
}
