// The core: one function that posts a video to a set of platforms, in parallel, and reports
// progress. Both the web server (server.js) and the CLI (cli.js) call this and nothing else.
import { byKey } from "./platforms.js";
import { log, logError } from "./util.js";

/**
 * @param {object} opts
 * @param {string}   opts.filePath   local path to the video
 * @param {string}   opts.caption
 * @param {string[]} opts.platforms  platform keys, e.g. ["instagram","tiktok"]
 * @param {object}   [opts.options]   per-platform options: { all: {durationSec}, youtube: {privacy,...}, tiktok: {mode,...}, instagram: {...} }
 * @param {string}   [opts.baseUrl]  public base URL of the app (only auth flows need it)
 * @param {(platform:string, update:object)=>void} [opts.onUpdate]  called whenever a platform's state changes
 * @returns {Promise<Record<string, {state:string, step:string, id?:string, url?:string, note?:string, error?:string}>>}
 */
export async function crosspost({ filePath, caption = "", platforms, options = {}, baseUrl = "", onUpdate = () => {} }) {
  const keys = platforms.filter((k) => byKey[k]);
  if (!keys.length) throw new Error("No valid platforms selected");

  const results = Object.fromEntries(keys.map((k) => [k, { state: "queued", step: "Queued" }]));
  const set = (k, patch) => {
    Object.assign(results[k], patch);
    const r = results[k];
    if (r.state === "error") logError(k, `Failed: ${r.error}`);
    else if (r.state === "done") log(k, `Done${r.url ? ` → ${r.url}` : ""}${r.note ? `  (${r.note})` : ""}`);
    else if (patch.step) log(k, r.step);
    onUpdate(k, r);
  };
  log("post", `${keys.join(", ")} ← ${filePath.split("/").pop()}`);

  // Parallel across platforms (they share nothing but the read-only file).
  // Sequential within a platform (each API step needs the previous step's id).
  await Promise.allSettled(
    keys.map(async (k) => {
      const p = byKey[k];
      if (!p.connected()) { set(k, { state: "error", step: "Failed", error: `${p.name} is not connected` }); return; }
      set(k, { state: "running", step: "Starting" });
      try {
        const out = await p.publish({ filePath, caption, baseUrl, options: { ...(options.all || {}), ...(options[k] || {}) }, onProgress: (step) => set(k, { step }) });
        set(k, { ...out, state: "done", step: "Done" });
      } catch (e) {
        set(k, { state: "error", step: "Failed", error: e.message });
      }
    })
  );
  return results;
}
