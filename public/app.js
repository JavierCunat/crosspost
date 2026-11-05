// Crosspost UI behavior — shared by both design directions. Expects the DOM ids used in index.html.
const PLATFORMS = [
  { key: "instagram", name: "Instagram Reels", limit: 2200 },
  { key: "facebook",  name: "Facebook Reels",  limit: 63206 },
  { key: "tiktok",    name: "TikTok",          limit: 2200 },
  { key: "youtube",   name: "YouTube Shorts",  limit: 5000 },
];
const $ = (s) => document.querySelector(s);
const state = {
  file: null, status: null, busy: false,
  selected: new Set(JSON.parse(localStorage.getItem("cp.selected") || '["instagram","facebook","tiktok","youtube"]')),
};

function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("show"), 2200); }

// ---- status / platform rows ----
async function loadStatus() {
  try { state.status = await (await fetch("/api/status")).json(); } catch { state.status = { platforms: {} }; }
  renderPlatforms();
  renderOpts();
}
function renderPlatforms(results) {
  const wrap = $("#platforms"); wrap.innerHTML = "";
  for (const p of PLATFORMS) {
    const st = state.status?.platforms?.[p.key] || {};
    const usable = Boolean(st.connected);
    const on = usable && state.selected.has(p.key);
    const r = results?.[p.key];
    const row = document.createElement("div");
    row.className = "row" + (usable ? "" : " row-off") + (r ? " row-" + r.state : "") + (on ? " row-on" : "");
    row.dataset.key = p.key;

    let detail = st.detail || (!st.configured ? "Not set up yet. Add its keys to .env." : !st.connected ? "Needs connecting." : "");
    if (st.configured && !st.connected) detail = st.canConnect ? "Needs connecting." : "Needs connecting — add the app's client id/secret to .env to enable Connect.";
    let trail;
    if (r) {
      if (r.state === "done") {
        detail = r.note;
        trail = `<span class="trail done">${r.url ? `<a href="${r.url}" target="_blank" rel="noopener">Open</a>` : ""}${r.copyCaption ? `<a href="#" data-copy>Copy caption</a>` : ""}<i class="mark ok" aria-label="done"></i></span>`;
      } else if (r.state === "error") {
        detail = r.error;
        trail = `<span class="trail"><i class="mark bad" aria-label="failed"></i></span>`;
      } else {
        detail = r.step + "…";
        trail = `<span class="trail"><i class="spin" aria-label="working"></i></span>`;
      }
    } else if (!st.configured) {
      trail = `<span class="trail muted">—</span>`;
    } else if (!st.connected) {
      trail = st.canConnect ? `<span class="trail"><a class="connect" href="/auth/${st.auth}">Connect</a></span>` : `<span class="trail muted">—</span>`;
    } else {
      trail = `<label class="switch"><input type="checkbox" ${on ? "checked" : ""} aria-label="Post to ${p.name}"><span></span></label>`;
    }
    row.innerHTML = `<i class="pf pf-${p.key}" aria-hidden="true"><img src="https://cdn.jsdelivr.net/npm/simple-icons@13.0.0/icons/${p.key}.svg" alt=""></i><div class="row-text"><div class="row-name">${p.name}</div><div class="row-detail">${detail}</div></div>${trail}`;
    const cb = row.querySelector("input[type=checkbox]");
    if (cb) cb.addEventListener("change", () => {
      cb.checked ? state.selected.add(p.key) : state.selected.delete(p.key);
      localStorage.setItem("cp.selected", JSON.stringify([...state.selected]));
      row.classList.toggle("row-on", cb.checked);
      updatePostButton();
    });
    row.querySelector("[data-copy]")?.addEventListener("click", (e) => { e.preventDefault(); navigator.clipboard.writeText($("#caption").value); toast("Caption copied"); });
    wrap.appendChild(row);
  }
  updatePostButton();
}

// ---- file handling ----
const drop = $("#drop"), fileInput = $("#file"), preview = $("#preview");
drop.addEventListener("click", () => { if (!state.file) fileInput.click(); });
drop.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !state.file) { e.preventDefault(); fileInput.click(); } });
["dragenter", "dragover"].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("drag"); }));
["dragleave", "drop"].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); if (ev === "drop" || e.relatedTarget === null) drop.classList.remove("drag"); }));
document.addEventListener("drop", (e) => { const f = e.dataTransfer?.files?.[0]; if (f && f.type.startsWith("video/")) setFile(f); });
fileInput.addEventListener("change", () => { if (fileInput.files[0]) setFile(fileInput.files[0]); });
$("#replace").addEventListener("click", (e) => { e.stopPropagation(); fileInput.value = ""; fileInput.click(); });

function fmtDur(s) { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
function setFile(f) {
  state.file = f;
  if (!f) { preview.removeAttribute("src"); drop.classList.remove("has"); $("#quality").textContent = ""; updatePostButton(); return; }
  preview.src = URL.createObjectURL(f);
  preview.play().catch(() => {});
  drop.classList.add("has");
  preview.onloadedmetadata = () => {
    const w = preview.videoWidth, h = preview.videoHeight, d = preview.duration;
    const warns = [];
    if (w > h) warns.push("Landscape — Reels and Shorts expect vertical");
    if (d > 180) warns.push("Over 3 minutes — YouTube won't treat it as a Short");
    if (d > 90) warns.push("Over 90 seconds — Instagram may reject it");
    $("#fileName").textContent = f.name;
    $("#fileMeta").textContent = `${fmtDur(d)}, ${w}×${h}, ${(f.size / 1048576).toFixed(1)} MB`;
    $("#fileWarn").textContent = warns.join(". ");
    $("#fileWarn").hidden = !warns.length;
    renderQuality(f, w, h, d);
    state.durationSec = d;
  };
  updatePostButton();
}


// ---- options (per platform; only what each API really supports) ----
const OPT_DEFAULTS = {
  instagram: { shareToFeed: true, comments: true },
  tiktok:    { mode: "inbox", privacy: "", comments: true, duet: true, stitch: true, yourBrand: false, brandedContent: false, aiGenerated: false },
  youtube:   { privacy: "private", notifySubscribers: false, madeForKids: false, aiGenerated: false },
};
let opts = (() => { try { return { ...structuredClone(OPT_DEFAULTS), ...JSON.parse(localStorage.getItem("cp.opts") || "{}") }; } catch { return structuredClone(OPT_DEFAULTS); } })();
for (const k of Object.keys(OPT_DEFAULTS)) opts[k] = { ...OPT_DEFAULTS[k], ...(opts[k] || {}) };
let creator = null; // TikTok creator_info, fetched lazily

function saveOpts() { localStorage.setItem("cp.opts", JSON.stringify(opts)); renderOpts(); }
const sw = (plat, key, label, sub = "") => `<label class="opt"><span class="l">${label}${sub ? `<small>${sub}</small>` : ""}</span><span class="switch"><input type="checkbox" data-opt="${plat}.${key}" ${opts[plat][key] ? "checked" : ""}><span></span></span></label>`;
const sel = (plat, key, label, choices, sub = "") => `<label class="opt"><span class="l">${label}${sub ? `<small>${sub}</small>` : ""}</span><select data-opt="${plat}.${key}">${choices.map(([v, t]) => `<option value="${v}" ${opts[plat][key] === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
const TT_PRIVACY = { PUBLIC_TO_EVERYONE: "Everyone", MUTUAL_FOLLOW_FRIENDS: "Friends", FOLLOWER_OF_CREATOR: "Followers", SELF_ONLY: "Only me" };

function renderOpts() {
  const st = state.status?.platforms || {};
  const icon = (k) => `<i class="pf pf-${k}"><img src="https://cdn.jsdelivr.net/npm/simple-icons@13.0.0/icons/${k}.svg" alt=""></i>`;
  const open = (k) => (sessionStorage.getItem("cp.open." + k) === "1" ? "open" : "");
  const ig = opts.instagram, tt = opts.tiktok, yt = opts.youtube;
  let html = "";

  html += `<details data-k="instagram" ${open("instagram")}><summary>${icon("instagram")}Instagram Reels<span class="sum">${ig.shareToFeed ? "On profile grid" : "Reels tab only"} · comments ${ig.comments ? "on" : "off"}</span></summary><div class="body">
    ${sw("instagram", "shareToFeed", "Also show on profile grid", "Off = appears in the Reels tab only")}
    ${sw("instagram", "comments", "Allow comments")}
    <div class="note">Remixing and sharing follow your account settings; Instagram's API has no per-post switch for them. Facebook Reels has no per-post options.</div>
  </div></details>`;

  const direct = tt.mode === "direct";
  const privChoices = (creator?.privacy_level_options || Object.keys(TT_PRIVACY)).map((v) => [v, TT_PRIVACY[v] || v]);
  html += `<details data-k="tiktok" ${open("tiktok")}><summary>${icon("tiktok")}TikTok<span class="sum">${direct ? `Direct · ${TT_PRIVACY[tt.privacy] || "Only me"}` : "Draft to inbox"}</span></summary><div class="body">
    ${sel("tiktok", "mode", "How to post", [["inbox", "Draft to my inbox"], ["direct", "Post directly"]], direct ? "Settings below are applied by the app" : "You set privacy, comments etc. in the TikTok app when you post")}
    ${direct ? `
      ${creator ? `<div class="note">Posting as <b>${creator.creator_nickname || creator.creator_username}</b>${creator.max_video_post_duration_sec ? ` · up to ${Math.round(creator.max_video_post_duration_sec / 60)} min` : ""}</div>` : `<div class="note">Loading your account's options…</div>`}
      ${sel("tiktok", "privacy", "Who can view", privChoices)}
      ${sw("tiktok", "comments", "Allow comments")}
      ${sw("tiktok", "duet", "Allow Duet")}
      ${sw("tiktok", "stitch", "Allow Stitch")}
      ${sw("tiktok", "yourBrand", "Your brand", "Promotes yourself or your own business")}
      ${sw("tiktok", "brandedContent", "Branded content", "Promotes another brand or a paid partnership")}
      ${sw("tiktok", "aiGenerated", "AI-generated content")}
      <div class="disc">${tt.brandedContent ? "By posting, you agree to TikTok's <a href=\"https://www.tiktok.com/legal/page/global/bc-policy/en\" target=\"_blank\" rel=\"noopener\">Branded Content Policy</a> and <a href=\"https://www.tiktok.com/legal/page/global/music-usage-confirmation/en\" target=\"_blank\" rel=\"noopener\">Music Usage Confirmation</a>." : "By posting, you agree to TikTok's <a href=\"https://www.tiktok.com/legal/page/global/music-usage-confirmation/en\" target=\"_blank\" rel=\"noopener\">Music Usage Confirmation</a>."}</div>
      <div class="note warn">Until the app passes TikTok's audit, direct posts are forced to “Only me” and your account must be set to private while posting. Inbox mode has neither limit.</div>
    ` : ""}
  </div></details>`;

  html += `<details data-k="youtube" ${open("youtube")}><summary>${icon("youtube")}YouTube Shorts<span class="sum">${yt.privacy[0].toUpperCase() + yt.privacy.slice(1)}${yt.notifySubscribers ? " · notify" : ""}</span></summary><div class="body">
    ${sel("youtube", "privacy", "Visibility", [["private", "Private"], ["unlisted", "Unlisted"], ["public", "Public"]], "Forced to private until the project passes Google's audit")}
    ${sw("youtube", "notifySubscribers", "Notify subscribers")}
    ${sw("youtube", "aiGenerated", "Altered or synthetic content", "YouTube's AI disclosure")}
    ${sw("youtube", "madeForKids", "Made for kids")}
    <div class="note">Hashtags in your caption become tags. Comment settings aren't in YouTube's API; your channel default applies.</div>
  </div></details>`;

  $("#opts").innerHTML = html;
  $("#opts").querySelectorAll("details").forEach((d) => d.addEventListener("toggle", () => {
    sessionStorage.setItem("cp.open." + d.dataset.k, d.open ? "1" : "0");
    if (d.dataset.k === "tiktok" && d.open && opts.tiktok.mode === "direct" && !creator) loadCreator();
  }));
  $("#opts").querySelectorAll("[data-opt]").forEach((el) => el.addEventListener("change", () => {
    const [plat, key] = el.dataset.opt.split(".");
    opts[plat][key] = el.type === "checkbox" ? el.checked : el.value;
    if (plat === "tiktok" && key === "mode" && el.value === "direct" && !creator) loadCreator();
    saveOpts();
  }));
}
async function loadCreator() {
  try {
    creator = await (await fetch("/api/tiktok/creator-info")).json();
    if (creator.error) throw new Error(creator.error);
    if (!creator.privacy_level_options?.includes(opts.tiktok.privacy)) opts.tiktok.privacy = creator.privacy_level_options?.[0] || "SELF_ONLY";
  } catch (e) { creator = { error: e.message, creator_nickname: "(couldn't load)" }; }
  renderOpts();
}

// ---- quality readout: the only "quality" lever is the source file ----
function renderQuality(f, w, h, d) {
  const mbps = (f.size * 8 / d) / 1e6;
  const short = Math.min(w, h), long = Math.max(w, h);
  const res = short >= 2160 ? "4K" : short >= 1080 ? "1080p" : short >= 720 ? "720p" : `${short}p`;
  const resOk = short >= 1080;
  const brOk = mbps >= (short >= 2160 ? 20 : 8);
  $("#quality").innerHTML =
    `<span class="${resOk ? "ok" : "bad"}"><b>${res}</b> ${w}×${h}</span> · <span class="${brOk ? "ok" : "bad"}"><b>${mbps.toFixed(1)} Mbps</b></span> · ${fmtDur(d)}` +
    (!resOk ? ` — export at 1080×1920 or higher` : !brOk ? ` — low bitrate; export at ${short >= 2160 ? "20" : "8–12"} Mbps+ (H.264/H.265, AAC)` : ` — platforms will re-encode, but this is a strong source`);
}

// ---- caption ----
const caption = $("#caption");
caption.value = localStorage.getItem("cp.caption") || "";
function renderCounts() {
  const n = caption.value.length;
  localStorage.setItem("cp.caption", caption.value);
  const over = PLATFORMS.filter((p) => n > p.limit && state.selected.has(p.key)).map((p) => p.name.split(" ")[0]);
  const title = (caption.value.split("\n").find((l) => l.trim()) || "").length;
  let msg = `${n.toLocaleString()} characters`;
  if (title > 100) msg += `. First line is ${title}; YouTube cuts the title at 100`;
  if (over.length) msg += `. Too long for ${over.join(" and ")}`;
  $("#counts").textContent = msg;
  $("#counts").classList.toggle("over", over.length > 0 || title > 100);
  autosize();
}
function autosize() { caption.style.height = "auto"; caption.style.height = Math.max(caption.scrollHeight, 140) + "px"; }
caption.addEventListener("input", renderCounts); renderCounts();

// ---- post ----
function updatePostButton() {
  const n = [...state.selected].filter((k) => state.status?.platforms?.[k]?.connected).length;
  const btn = $("#post");
  btn.disabled = state.busy || !state.file || n === 0;
  btn.textContent = state.busy ? "Posting…" : n > 1 ? `Post to ${n} platforms` : n === 1 ? "Post" : "Post";
  $("#hint").textContent = !state.file ? "Add a video to start." : n === 0 ? "Choose at least one platform." : "";
}

$("#post").addEventListener("click", async () => {
  const platforms = [...state.selected].filter((k) => state.status?.platforms?.[k]?.connected);
  const fd = new FormData();
  fd.append("video", state.file);
  fd.append("caption", caption.value);
  fd.append("platforms", JSON.stringify(platforms));
  fd.append("options", JSON.stringify({ ...opts, all: { durationSec: state.durationSec } }));
  state.busy = true; updatePostButton();
  renderPlatforms(Object.fromEntries(platforms.map((k) => [k, { state: "running", step: "Uploading" }])));
  let data;
  try {
    const r = await fetch("/api/post", { method: "POST", body: fd });
    data = await r.json();
    if (!r.ok) throw new Error(data.error || "Upload failed");
  } catch (e) {
    state.busy = false; toast(e.message); renderPlatforms(); return;
  }
  pollJob(data.id);
});

async function pollJob(id) {
  const job = await (await fetch(`/api/jobs/${id}`)).json();
  renderPlatforms(job.results);
  if (!job.finishedAt) return setTimeout(() => pollJob(id), 2000);
  state.busy = false; updatePostButton();
  const bad = Object.values(job.results).filter((r) => r.state === "error").length;
  toast(bad ? `Finished with ${bad} problem${bad > 1 ? "s" : ""}` : "Posted everywhere");
}

// ---- init ----
loadStatus();
const q = new URLSearchParams(location.search);
if (q.get("connected")) { toast(`${q.get("connected")} connected`); history.replaceState({}, "", "/"); }
