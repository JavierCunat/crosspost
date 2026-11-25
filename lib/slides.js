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
export function makeSlideshow({ images, seconds = 3, transition = "slide", transitionSec = 0.45, width = 1080, height = 1920, outPath, onProgress = () => {} }) {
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

  args.push("-filter_complex", fit + chain, "-map", `[${outLabel}]`, "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-r", "30", "-pix_fmt", "yuv420p", "-movflags", "+faststart", outPath);

  onProgress(`Rendering ${images.length} slides`);
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", args); let err = "";
    p.stderr.on("data", (d) => { err += d; });
    p.on("error", (e) => reject(new Error(`ffmpeg: ${e.message}`)));
    p.on("close", (code) => code === 0 ? resolve({ path: outPath, durationSec: images.length * D - (images.length - 1) * T }) : reject(new Error(`ffmpeg failed: ${err.trim().split("\n").pop() || code}`)));
  });
}

// ---------- pull the images of a TikTok photo post ----------
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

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
  const res = await fetch(`https://www.tiktok.com/player/api/v1/items?${q}`, {
    headers: { "User-Agent": UA, Accept: "application/json", "Accept-Language": "en-US,en;q=0.9", Referer: `https://www.tiktok.com/embed/v2/${id}` },
  });
  if (!res.ok) throw new Error(`TikTok returned HTTP ${res.status}`);
  const j = await res.json().catch(() => ({}));
  const item = j.items?.[0];
  if (!item) throw new Error(j.extra?.fatal_item_ids?.length ? "TikTok says that post isn't available. Is it public?" : "TikTok didn't return the post (it may have changed its player API)");
  const imgs = item.image_post_info?.images || [];
  if (!imgs.length) throw new Error("That post is a video, not a photo post");
  const pick = (im) => (im.display_image?.url_list || im.owner_watermark_image?.url_list || [])[0];
  return {
    id,
    author: item.author_info?.unique_id,
    caption: item.desc || "",
    title: item.image_post_info?.title || "",
    images: imgs.map(pick).filter(Boolean),
    music: item.music_info?.title ? `${item.music_info.title}${item.music_info.author ? ` by ${item.music_info.author}` : ""}` : "",
  };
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
