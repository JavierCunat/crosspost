// Turn a set of still images into a vertical video (TikTok-slides → Reels). Needs ffmpeg on PATH.
import { spawn, spawnSync } from "node:child_process";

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
