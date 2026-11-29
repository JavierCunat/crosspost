import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOKENS_PATH = path.join(__dirname, "..", "tokens.json");

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function loadTokens() {
  try {
    return JSON.parse(fs.readFileSync(TOKENS_PATH, "utf8"));
  } catch {
    return {};
  }
}

export function saveTokens(patch) {
  const current = loadTokens();
  const next = { ...current, ...patch };
  fs.writeFileSync(TOKENS_PATH, JSON.stringify(next, null, 2));
  return next;
}

// Logging. Every step of a post is printed as "[time] [platform] message"; DEBUG=1 also prints every API response.
export const DEBUG = /^(1|true|yes)$/i.test(process.env.DEBUG || "");
const stamp = () => new Date().toTimeString().slice(0, 8);
export function log(tag, ...rest) { console.log(`${stamp()} [${tag}]`, ...rest); }
export function logError(tag, ...rest) { console.error(`${stamp()} [${tag}]`, ...rest); }

export async function jsonOrThrow(res, label) {
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (DEBUG) log("api", `${label}: HTTP ${res.status}`, text.slice(0, 1500));
  if (!res.ok) {
    const msg =
      data?.error?.message ||
      data?.error?.error_user_msg ||
      data?.error?.log_id ||
      data?.message ||
      text.slice(0, 300);
    if (!DEBUG) logError("api", `${label}: HTTP ${res.status}`, text.slice(0, 1500));
    throw new Error(`${label}: HTTP ${res.status} — ${msg}`);
  }
  return data;
}

// Caption helpers. Platforms differ on where the "title" lives.
export function firstLine(caption, max = 100) {
  const line = (caption || "").split("\n").find((l) => l.trim()) || "Untitled";
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
}
