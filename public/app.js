// Crosspost UI. Platform rows carry their own options behind a small sliders button.
import { mountWater, THEMES } from "./water.js";
const PLATFORMS = [
  { key: "instagram", name: "Instagram Reels", limit: 2200 },
  { key: "facebook",  name: "Facebook Reels",  limit: 63206 },
  { key: "tiktok",    name: "TikTok",          limit: 2200 },
  { key: "youtube",   name: "YouTube Shorts",  limit: 5000 },
];
const $ = (s) => document.querySelector(s);
function ordered() {
  let order = []; try { order = JSON.parse(localStorage.getItem("cp.order") || "[]"); } catch {}
  return [...PLATFORMS].sort((a, b) => { const ia = order.indexOf(a.key), ib = order.indexOf(b.key); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); });
}
const ICON = (k) => `<i class="pf pf-${k}" aria-hidden="true"><img src="https://cdn.jsdelivr.net/npm/simple-icons@13.0.0/icons/${k}.svg" alt=""></i>`;
const GEAR = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg>`;

const state = {
  file: null, status: null, busy: false, durationSec: 0, results: null,
  selected: new Set(JSON.parse(localStorage.getItem("cp.selected") || '["instagram","facebook","tiktok","youtube"]')),
  open: new Set(),
};
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("show"), 2200); }

// ---------- options ----------
const OPT_DEFAULTS = {
  instagram: { shareToFeed: true, comments: true, trial: "off" },
  tiktok:    { mode: "inbox", privacy: "", comments: true, duet: true, stitch: true, yourBrand: false, brandedContent: false, aiGenerated: false },
  youtube:   { privacy: "private", notifySubscribers: false, madeForKids: false, aiGenerated: false },
};
let opts = (() => { try { return JSON.parse(localStorage.getItem("cp.opts") || "{}"); } catch { return {}; } })();
for (const k of Object.keys(OPT_DEFAULTS)) opts[k] = { ...OPT_DEFAULTS[k], ...(opts[k] || {}) };
let creator = null;
const TT_PRIVACY = { PUBLIC_TO_EVERYONE: "Everyone", MUTUAL_FOLLOW_FRIENDS: "Friends", FOLLOWER_OF_CREATOR: "Followers", SELF_ONLY: "Only me" };

const sw = (plat, key, label, sub = "") => `<label class="opt"><span class="l">${label}${sub ? `<small>${sub}</small>` : ""}</span><span class="switch"><input type="checkbox" data-opt="${plat}.${key}" ${opts[plat][key] ? "checked" : ""}><span></span></span></label>`;
const sel = (plat, key, label, choices, sub = "") => `<label class="opt"><span class="l">${label}${sub ? `<small>${sub}</small>` : ""}</span><select data-opt="${plat}.${key}">${choices.map(([v, t]) => `<option value="${v}" ${opts[plat][key] === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;

function drawerHtml(k, st) {
  if (k === "instagram") { const trial = opts.instagram.trial !== "off"; return `
    ${sel("instagram", "trial", "Trial reel", [["off", "No, post normally"], ["manual", "Yes, I'll share it later"], ["auto", "Yes, share if it does well"]], trial ? "Shown to non-followers first" : "")}
    ${trial ? "" : sw("instagram", "shareToFeed", "Show on profile grid", "Off: Reels tab only")}
    ${sw("instagram", "comments", "Allow comments")}
    <div class="note">Remix and share settings follow your account.</div>`; }
  if (k === "facebook") return `<div class="note">Posts to your Page. No per-post options.</div>`;
  if (k === "tiktok") {
    const tt = opts.tiktok, direct = tt.mode === "direct";
    const privChoices = (creator?.privacy_level_options || Object.keys(TT_PRIVACY)).map((v) => [v, TT_PRIVACY[v] || v]);
    return `
    ${sel("tiktok", "mode", "How to post", [["inbox", "Draft to my inbox"], ["direct", "Post directly"]], direct ? "" : "You finish the post in the TikTok app")}
    ${direct ? `
      <div class="note">${creator ? `Posting as <b>${creator.creator_nickname || creator.creator_username}</b>${creator.max_video_post_duration_sec ? ` · up to ${Math.round(creator.max_video_post_duration_sec / 60)} min` : ""}` : "Loading your account's options…"}</div>
      ${sel("tiktok", "privacy", "Who can view", privChoices)}
      ${sw("tiktok", "comments", "Allow comments")}
      ${sw("tiktok", "duet", "Allow Duet")}
      ${sw("tiktok", "stitch", "Allow Stitch")}
      ${sw("tiktok", "yourBrand", "Your brand", "Promotes you or your business")}
      ${sw("tiktok", "brandedContent", "Branded content", "Paid partnership")}
      ${sw("tiktok", "aiGenerated", "AI-generated")}
      <div class="disc">${tt.brandedContent ? `By posting, you agree to TikTok's <a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noopener">Branded Content Policy</a> and <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noopener">Music Usage Confirmation</a>.` : `By posting, you agree to TikTok's <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noopener">Music Usage Confirmation</a>.`}</div>
      <div class="note warn">Until the app passes TikTok's audit, direct posts are “Only me” and your account must be private while posting.</div>` : ""}`;
  }
  if (k === "youtube") return `
    ${sel("youtube", "privacy", "Visibility", [["private", "Private"], ["unlisted", "Unlisted"], ["public", "Public"]], "Private until the project passes Google's audit")}
    ${sw("youtube", "notifySubscribers", "Notify subscribers")}
    ${sw("youtube", "aiGenerated", "Altered or synthetic content")}
    ${sw("youtube", "madeForKids", "Made for kids")}
    <div class="note">Caption hashtags become tags. Comments follow your channel default.</div>`;
  return "";
}
async function loadCreator() {
  try {
    creator = await (await fetch("/api/tiktok/creator-info")).json();
    if (creator.error) throw new Error(creator.error);
    if (!creator.privacy_level_options?.includes(opts.tiktok.privacy)) opts.tiktok.privacy = creator.privacy_level_options?.[0] || "SELF_ONLY";
  } catch (e) { creator = { error: e.message, creator_nickname: "(couldn't load)" }; }
  renderPlatforms();
}

// ---------- rows ----------
async function loadStatus() {
  try { state.status = await (await fetch("/api/status")).json(); } catch { state.status = { platforms: {} }; }
  $("#writeBtn").hidden = !state.status.caption;
  renderPlatforms();
}
function renderPlatforms() {
  const wrap = $("#platforms"); wrap.innerHTML = "";
  for (const p of ordered()) {
    const st = state.status?.platforms?.[p.key] || {};
    const usable = Boolean(st.connected);
    const on = usable && state.selected.has(p.key);
    const r = state.results?.[p.key];
    const row = document.createElement("div");
    row.className = "row" + (usable ? (on ? " row-on" : " row-off") : " row-unavailable") + (r ? " row-" + r.state : "");
    row.dataset.key = p.key;
    row.draggable = !state.busy;

    let status = "";
    let trail;
    if (r) {
      if (r.state === "done") { status = r.note; trail = `<span class="trail done">${r.url ? `<a href="${r.url}" target="_blank" rel="noopener">Open</a>` : ""}${r.copyCaption ? `<a href="#" data-copy>Copy caption</a>` : ""}<i class="mark ok"></i></span>`; }
      else if (r.state === "error") { status = r.error; trail = `<span class="trail"><i class="mark bad"></i></span>`; }
      else { status = r.step + "…"; trail = `<span class="trail"><i class="spin"></i></span>`; }
    } else if (!st.configured) {
      status = "Not set up"; trail = `<span class="trail"></span>`;
    } else if (!st.connected) {
      trail = st.canConnect ? `<span class="trail"><a href="/auth/${st.auth}">Connect</a></span>` : `<span class="trail"></span>`;
      if (!st.canConnect) status = "Needs credentials";
    } else {
      trail = `<span class="trail"></span>`;
    }
    const open = state.open.has(p.key);
    row.innerHTML = `
      <div class="row-head">
        ${ICON(p.key)}
        <div><div class="row-name">${p.name}</div>${status ? `<div class="row-status">${status}</div>` : ""}</div>
        <button class="gear ${usable && !r ? "" : "hidden"}" type="button" aria-label="${p.name} options" aria-expanded="${open}">${GEAR}</button>
        ${trail}
      </div>
      <div class="drawer ${open ? "open" : ""}">${open ? drawerHtml(p.key, st) : ""}</div>`;

    if (usable && !r) row.querySelector(".pf").addEventListener("click", () => togglePlatform(p.key));
    // the whole row header opens the options; the icon toggles the platform; links/marks do their own thing
    row.querySelector(".row-head").addEventListener("click", (e) => {
      if (e.target.closest(".pf, a, .trail")) return;
      if (!usable || r) return;
      state.open.has(p.key) ? state.open.delete(p.key) : state.open.add(p.key);
      if (p.key === "tiktok" && state.open.has("tiktok") && opts.tiktok.mode === "direct" && !creator) loadCreator();
      renderPlatforms();
    });
    row.querySelectorAll("[data-opt]").forEach((el) => el.addEventListener("change", () => {
      const [plat, key] = el.dataset.opt.split(".");
      opts[plat][key] = el.type === "checkbox" ? el.checked : el.value;
      localStorage.setItem("cp.opts", JSON.stringify(opts));
      if (plat === "tiktok" && key === "mode" && el.value === "direct" && !creator) loadCreator();
      renderPlatforms();
    }));
    row.querySelector("[data-copy]")?.addEventListener("click", (e) => { e.preventDefault(); navigator.clipboard.writeText($("#caption").value); toast("Caption copied"); });
    wrap.appendChild(row);
  }
  enableReorder(wrap);
  updatePostButton();
  requestAnimationFrame(drawWires);
}

// ---------- drag to reorder ----------
let dragKey = null;
function enableReorder(wrap) {
  wrap.querySelectorAll(".row").forEach((row) => {
    row.addEventListener("dragstart", (e) => {
      if (e.target.closest(".gear, .drawer, a, select, input")) { e.preventDefault(); return; }
      dragKey = row.dataset.key; row.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragKey);
    });
    row.addEventListener("dragend", () => { dragKey = null; wrap.querySelectorAll(".row").forEach((r) => r.classList.remove("dragging", "over-top", "over-bottom")); });
    row.addEventListener("dragover", (e) => {
      if (!dragKey || dragKey === row.dataset.key) return;
      e.preventDefault(); e.dataTransfer.dropEffect = "move";
      const r = row.getBoundingClientRect(); const top = e.clientY < r.top + r.height / 2;
      row.classList.toggle("over-top", top); row.classList.toggle("over-bottom", !top);
      requestAnimationFrame(drawWires);
    });
    row.addEventListener("dragleave", () => row.classList.remove("over-top", "over-bottom"));
    row.addEventListener("drop", (e) => {
      e.preventDefault(); if (!dragKey || dragKey === row.dataset.key) return;
      const r = row.getBoundingClientRect(); const before = e.clientY < r.top + r.height / 2;
      const order = ordered().map((p) => p.key).filter((k) => k !== dragKey);
      const idx = order.indexOf(row.dataset.key) + (before ? 0 : 1);
      order.splice(idx, 0, dragKey);
      localStorage.setItem("cp.order", JSON.stringify(order));
      dragKey = null; renderPlatforms();
    });
  });
}

function toggleAll() {
  if (state.busy) return;
  const usable = PLATFORMS.map((p) => p.key).filter((k) => state.status?.platforms?.[k]?.connected);
  const anyOn = usable.some((k) => state.selected.has(k));
  if (anyOn) usable.forEach((k) => state.selected.delete(k)); else usable.forEach((k) => state.selected.add(k));
  localStorage.setItem("cp.selected", JSON.stringify([...state.selected]));
  renderPlatforms(); renderCounts();
}
function togglePlatform(k) {
  if (state.busy) return;
  state.selected.has(k) ? state.selected.delete(k) : state.selected.add(k);
  localStorage.setItem("cp.selected", JSON.stringify([...state.selected]));
  renderPlatforms(); renderCounts();
}

// ---------- wires: curves from the phone to each platform; click a wire to toggle ----------
const wires = $("#wires");
function drawWires() {
  const src = $("#drop").getBoundingClientRect();
  const x1 = src.right, y1 = src.top + src.height / 2;
  let html = `<circle class="port" cx="${x1}" cy="${y1}" r="6"><title>Select or clear all</title></circle>`;
  for (const p of ordered()) {
    const row = document.querySelector(`.row[data-key="${p.key}"]`); if (!row) continue;
    const icon = row.querySelector(".pf").getBoundingClientRect();
    const x2 = icon.left - 6, y2 = icon.top + icon.height / 2;
    const st = state.status?.platforms?.[p.key] || {};
    const r = state.results?.[p.key];
    const usable = Boolean(st.connected);
    const cls = !usable ? "off unavailable" : r ? (r.state === "done" ? "done" : r.state === "error" ? "error" : "running") : state.selected.has(p.key) ? "on" : "off";
    const dx = Math.max(80, (x2 - x1) * 0.6);
    const d = `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
    html += `<g class="${cls}" data-key="${p.key}"><path class="wire" d="${d}"/><circle class="dot" cx="${x2}" cy="${y2}" r="3"/>${usable && !r ? `<path class="hit" d="${d}"><title>${state.selected.has(p.key) ? "Click to skip" : "Click to include"} ${p.name}</title></path>` : ""}</g>`;
  }
  wires.innerHTML = html;
  wires.querySelectorAll(".hit").forEach((el) => el.addEventListener("click", () => togglePlatform(el.parentNode.dataset.key)));
  wires.querySelector(".port").addEventListener("click", toggleAll);
  drawBadges();
}

// A short label mid-wire for the one thing you'd otherwise open the drawer to learn.
function badgeText(k, st, r) {
  if (!st.connected) return st.configured ? "Connect" : "Not set up";
  if (r) return r.state === "done" ? "Done" : r.state === "error" ? "Failed" : (r.step || "").replace(/ (on|to) .*$/, "");
  if (k === "instagram") return opts.instagram.trial !== "off" ? "Trial reel" : opts.instagram.shareToFeed ? "Reel + grid" : "Reel";
  if (k === "facebook") return "Page";
  if (k === "tiktok") return opts.tiktok.mode === "direct" ? `Direct · ${({PUBLIC_TO_EVERYONE:"Everyone",MUTUAL_FOLLOW_FRIENDS:"Friends",FOLLOWER_OF_CREATOR:"Followers",SELF_ONLY:"Only me"})[opts.tiktok.privacy] || "Only me"}` : "Inbox draft";
  if (k === "youtube") return opts.youtube.privacy[0].toUpperCase() + opts.youtube.privacy.slice(1);
  return "";
}
function drawBadges() {
  const layer = $("#badges"); layer.innerHTML = "";
  for (const g of wires.querySelectorAll("g[data-key]")) {
    const k = g.dataset.key, path = g.querySelector(".wire");
    const i = ordered().findIndex((p) => p.key === k); const len = path.getTotalLength(); const m = path.getPointAtLength(len * (0.66 + (i % 2) * 0.12));
    const st = state.status?.platforms?.[k] || {}; const r = state.results?.[k];
    const b = document.createElement("button"); b.type = "button";
    b.className = "badge " + (r ? r.state : state.selected.has(k) && st.connected ? "on" : "off");
    b.style.left = m.x + "px"; b.style.top = m.y + "px";
    b.textContent = badgeText(k, st, r);
    b.title = st.connected && !r ? "Options" : "";
    b.addEventListener("click", () => {
      if (!st.connected) { if (st.canConnect) location.href = `/auth/${st.auth}`; return; }
      if (r) return;
      state.open.has(k) ? state.open.delete(k) : state.open.add(k);
      if (k === "tiktok" && state.open.has("tiktok") && opts.tiktok.mode === "direct" && !creator) loadCreator();
      renderPlatforms();
    });
    layer.appendChild(b);
  }
}
addEventListener("resize", () => requestAnimationFrame(drawWires));
addEventListener("scroll", () => requestAnimationFrame(drawWires), { passive: true });
new ResizeObserver(() => requestAnimationFrame(drawWires)).observe(document.body);

// ---------- file ----------
const drop = $("#drop"), fileInput = $("#file"), preview = $("#preview");
drop.addEventListener("click", (e) => { if (e.target.closest(".ttlink")) return; if (!state.file) fileInput.click(); });
drop.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !state.file) { e.preventDefault(); fileInput.click(); } });
["dragenter", "dragover"].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("drag"); }));
["dragleave", "drop"].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); if (ev === "drop" || e.relatedTarget === null) drop.classList.remove("drag"); }));
function takeFiles(list) {
  const files = [...(list || [])]; if (!files.length) return;
  const imgs = files.filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type));
  if (imgs.length) return openSlides(imgs);
  const v = files.find((f) => f.type.startsWith("video/")); if (v) setFile(v);
}
document.addEventListener("drop", (e) => takeFiles(e.dataTransfer?.files));
fileInput.addEventListener("change", () => takeFiles(fileInput.files));
$("#replace").addEventListener("click", (e) => { e.stopPropagation(); fileInput.value = ""; fileInput.click(); });

function fmtDur(s) { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
function setFile(f) {
  state.file = f; state.results = null; cover.ms = null; cover.stripFor = null; if (cover.picking) closePicker(false); setCoverChip();
  if (!f) { preview.removeAttribute("src"); drop.classList.remove("has"); $("#quality").textContent = ""; updatePostButton(); return; }
  preview.src = URL.createObjectURL(f); preview.play().catch(() => {});
  drop.classList.add("has");
  preview.onloadedmetadata = () => {
    const w = preview.videoWidth, h = preview.videoHeight, d = preview.duration;
    const warns = [];
    if (w > h) warns.push("Landscape — Reels and Shorts expect vertical");
    if (d > 180) warns.push("Over 3 minutes — YouTube won't treat it as a Short");
    if (d > 90) warns.push("Over 90 seconds — Instagram may reject it");
    if (state.note) { warns.push(state.note); state.note = ""; }
    $("#fileName").textContent = f.name;
    $("#fileMeta").textContent = `${fmtDur(d)} · ${w}×${h} · ${(f.size / 1048576).toFixed(1)} MB`;
    $("#fileWarn").textContent = warns.join(". "); $("#fileWarn").hidden = !warns.length;
    renderQuality(f, w, h, d); state.durationSec = d;
  };
  renderPlatforms();
}
function renderQuality(f, w, h, d) {
  const mbps = (f.size * 8 / d) / 1e6, short = Math.min(w, h);
  const res = short >= 2160 ? "4K" : short >= 1080 ? "1080p" : short >= 720 ? "720p" : `${short}p`;
  const resOk = short >= 1080, brOk = mbps >= (short >= 2160 ? 20 : 8);
  $("#quality").innerHTML = `<span class="${resOk ? "ok" : "bad"}"><b>${res}</b></span> · <span class="${brOk ? "ok" : "bad"}"><b>${mbps.toFixed(1)} Mbps</b></span>` +
    (!resOk ? `. Export at 1080×1920 or higher` : !brOk ? `. Export at ${short >= 2160 ? "20" : "8 to 12"} Mbps or more` : ``);
}

// ---------- slides -> video ----------
// slides.items: [{ file }] for dropped images or [{ url, idx }] for a TikTok post
const slides = { items: [], open: false, tiktok: null, audioFile: null };
const slidesPanel = $("#slidesPanel"), slideGrid = $("#slideGrid"), soundSel = $("#soundSel"), audioIn = $("#audioIn");
function needFfmpeg() {
  if (state.status && state.status.ffmpeg === false) { alert("Making a video from images needs ffmpeg.\n\nIn Terminal: brew install ffmpeg\nthen restart Crosspost."); return true; }
  return false;
}
function openSlides(imgs) {
  if (needFfmpeg()) return;
  slides.items = imgs.slice(0, 30).map((file) => ({ file })); slides.tiktok = null;
  showSlides();
}
function openTikTokSlides(post, url) {
  if (needFfmpeg()) return;
  slides.items = post.images.map((u, idx) => ({ url: u, idx })); slides.tiktok = { url, post };
  showSlides();
}
function showSlides() {
  slides.open = true; slides.audioFile = null;
  slidesPanel.parentElement.classList.add("slides");
  slidesPanel.style.setProperty("--pick-top", `${drop.offsetTop + drop.offsetHeight + 12}px`);
  slidesPanel.hidden = false; $("#slideErr").textContent = "";
  renderSoundOptions(); renderSlides();
}
function closeSlides() { slides.open = false; slidesPanel.hidden = true; slidesPanel.parentElement.classList.remove("slides"); slides.items = []; slides.tiktok = null; slides.audioFile = null; }
function renderSoundOptions() {
  const m = slides.tiktok?.post.music;
  soundSel.innerHTML = "";
  if (m?.url || m?.ytdlp) {
    const o = document.createElement("option"); o.value = "tiktok"; o.textContent = `TikTok sound`; soundSel.appendChild(o);
  }
  for (const [v, t] of [["file", "Audio file…"], ["none", "None"]]) { const o = document.createElement("option"); o.value = v; o.textContent = t; soundSel.appendChild(o); }
  soundSel.value = m?.url || m?.ytdlp ? "tiktok" : "none";
  renderSoundInfo();
}
function renderSoundInfo() {
  const info = $("#soundInfo"), m = slides.tiktok?.post.music; info.className = ""; let t = "";
  $("#audioPick").hidden = soundSel.value !== "file";
  if (soundSel.value === "tiktok" && m) {
    t = `${m.title}${m.author ? ` by ${m.author}` : ""}`;
    if (!m.original) { t += ". Licensed track: Instagram usually matches it to its catalog, sometimes mutes it"; info.className = "warn"; }
  } else if (soundSel.value === "file") t = slides.audioFile ? slides.audioFile.name : "";
  else if (m && !m.url && !m.ytdlp) t = `No audio from TikTok for "${m.title}"`;
  info.textContent = t; info.title = t;
}
soundSel.addEventListener("change", renderSoundInfo);
$("#audioPick").addEventListener("click", () => audioIn.click());
audioIn.addEventListener("change", () => { slides.audioFile = audioIn.files[0] || null; renderSoundInfo(); });
function renderSlides() {
  slideGrid.innerHTML = "";
  slides.items.forEach((it, i) => {
    const d = document.createElement("div"); d.className = "sl"; d.draggable = true; d.dataset.i = i;
    const im = document.createElement("img"); im.src = it.file ? URL.createObjectURL(it.file) : it.url; im.alt = it.file?.name || `Slide ${i + 1}`; im.referrerPolicy = "no-referrer";
    const n = document.createElement("i"); n.textContent = i + 1;
    d.append(im, n);
    d.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", String(i)); e.dataTransfer.effectAllowed = "move"; });
    d.addEventListener("dragover", (e) => { e.preventDefault(); e.stopPropagation(); d.classList.add("over"); });
    d.addEventListener("dragleave", () => d.classList.remove("over"));
    d.addEventListener("drop", (e) => {
      e.preventDefault(); e.stopPropagation(); d.classList.remove("over");
      const from = Number(e.dataTransfer.getData("text/plain")); if (Number.isNaN(from) || from === i) return;
      const [m] = slides.items.splice(from, 1); slides.items.splice(i, 0, m); renderSlides();
    });
    slideGrid.appendChild(d);
  });
  slideInfo();
}
function slideInfo() {
  const n = slides.items.length, s = Number($("#slideSec").value) || 3, fx = $("#slideFx").value;
  const t = fx === "cut" ? 0 : Math.min(0.45, s / 2);
  $("#slideInfo").textContent = `${n} slide${n === 1 ? "" : "s"} · ${fmtDur(n * s - (n - 1) * t)}`;
}
$("#slideSec").addEventListener("input", slideInfo); $("#slideFx").addEventListener("change", slideInfo);
$("#slideCancel").addEventListener("click", closeSlides);
$("#slideMake").addEventListener("click", async () => {
  const btn = $("#slideMake"); btn.disabled = true; btn.textContent = "Rendering…"; $("#slideErr").textContent = "";
  try {
    const fd = new FormData();
    if (slides.tiktok) { fd.append("tiktok", slides.tiktok.url); fd.append("order", JSON.stringify(slides.items.map((it) => it.idx))); }
    else slides.items.forEach((it, i) => fd.append(`img${i}`, it.file, it.file.name));
    fd.append("seconds", $("#slideSec").value); fd.append("transition", $("#slideFx").value);
    fd.append("sound", soundSel.value);
    if (soundSel.value === "file" && slides.audioFile) fd.append("audio", slides.audioFile, slides.audioFile.name);
    const r = await fetch("/api/slides", { method: "POST", body: fd }); const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.statusText);
    const blob = await (await fetch(j.url)).blob();
    const tt = slides.tiktok, soundUsed = soundSel.value;
    const name = tt ? `tiktok-${tt.post.id}.mp4` : `slides-${new Date().toISOString().slice(0, 10)}.mp4`;
    if (tt?.post.caption) { const capEl = $("#caption"); if (!capEl.value.trim()) { capEl.value = tt.post.caption; capEl.dispatchEvent(new Event("input")); } }
    if (soundUsed === "none" && tt?.post.music) state.note = `Silent video. The TikTok used "${tt.post.music.title}"`;
    else if (soundUsed === "tiktok" && tt?.post.music && !tt.post.music.original) state.note = `Licensed audio baked in. Instagram usually links it to the song page; if it mutes it, repost from the app`;
    closeSlides(); setFile(new File([blob], name, { type: "video/mp4" }));
  } catch (e) { $("#slideErr").textContent = e.message; }
  finally { btn.disabled = false; btn.textContent = "Make video"; }
});

// from a TikTok photo post link: look it up, then open the slides panel
$("#ttForm").addEventListener("submit", async (e) => {
  e.preventDefault(); e.stopPropagation();
  const url = $("#ttUrl").value.trim(); if (!url) return;
  if (state.status && state.status.ffmpeg === false) { setTtMsg("Needs ffmpeg: brew install ffmpeg, then restart Crosspost", true); return; }
  const btn = $("#ttGo"); btn.disabled = true; setTtMsg("Looking up the post…");
  try {
    const r = await fetch("/api/tiktok/post", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }) });
    const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText);
    setTtMsg(""); $("#ttUrl").value = "";
    openTikTokSlides(j, url);
  } catch (err) { setTtMsg(err.message, true); }
  finally { btn.disabled = false; }
});
function setTtMsg(t, bad = false) { const m = $("#ttMsg"); m.textContent = t; m.classList.toggle("bad", bad); }

// ---------- cover frame ----------
const cover = { ms: null, picking: false, stripFor: null };
const pick = $("#coverPick"), scrub = $("#scrub"), strip = $("#strip");
function fmtMs(ms) { return fmtDur(ms / 1000); }
function setCoverChip() { const c = $("#coverChip"); c.hidden = cover.ms === null; c.textContent = cover.ms === null ? "" : `Cover ${fmtMs(cover.ms)}`; }
async function buildStrip(file, duration) {
  if (cover.stripFor === file) return;
  cover.stripFor = file; strip.innerHTML = "";
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = URL.createObjectURL(file);
  await new Promise((r) => { v.onloadedmetadata = r; });
  const c = document.createElement("canvas"); c.width = 72; c.height = 128; const ctx = c.getContext("2d");
  const N = 10;
  for (let i = 0; i < N; i++) {
    const t = (duration * (i + 0.5)) / N;
    await new Promise((r) => { v.onseeked = r; v.currentTime = t; });
    const s = Math.max(c.width / v.videoWidth, c.height / v.videoHeight), w = v.videoWidth * s, hh = v.videoHeight * s;
    ctx.drawImage(v, (c.width - w) / 2, (c.height - hh) / 2, w, hh);
    const img = document.createElement("img"); img.src = c.toDataURL("image/jpeg", 0.7); img.dataset.ms = Math.round(t * 1000); img.alt = fmtMs(t * 1000);
    img.addEventListener("click", () => seekCover(Number(img.dataset.ms)));
    strip.appendChild(img);
  }
  URL.revokeObjectURL(v.src);
}
function seekCover(ms) {
  preview.pause(); preview.currentTime = ms / 1000;
  scrub.value = Math.round((ms / 1000 / (preview.duration || 1)) * 1000);
  $("#coverTime").textContent = fmtMs(ms);
  strip.querySelectorAll("img").forEach((im) => im.classList.toggle("sel", Math.abs(Number(im.dataset.ms) - ms) < (preview.duration * 1000) / 20));
  cover._pending = ms;
}
function openPicker() {
  if (!state.file || cover.picking) return;
  cover.picking = true; drop.classList.add("picking"); pick.parentElement.classList.add("picking");
  pick.parentElement.style.setProperty("--pick-top", `${drop.offsetTop + drop.offsetHeight + 12}px`); pick.hidden = false;
  buildStrip(state.file, preview.duration);
  seekCover(cover.ms ?? Math.round(preview.currentTime * 1000));
}
function closePicker(keep) {
  cover.picking = false; drop.classList.remove("picking"); pick.parentElement.classList.remove("picking"); pick.hidden = true;
  if (keep) cover.ms = cover._pending;
  setCoverChip();
  if (cover.ms === null) preview.play().catch(() => {}); else { preview.currentTime = cover.ms / 1000; preview.pause(); }
}
drop.addEventListener("click", () => { if (state.file && !cover.picking && !slides.open) openPicker(); });
scrub.addEventListener("input", () => seekCover(Math.round((scrub.value / 1000) * preview.duration * 1000)));
$("#coverUse").addEventListener("click", () => closePicker(true));
$("#coverCancel").addEventListener("click", () => closePicker(false));
// capture the chosen frame as a JPEG for platforms that want an image (YouTube)
async function captureCover() {
  if (cover.ms === null) return null;
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(state.file);
  await new Promise((r) => { v.onloadedmetadata = r; });
  await new Promise((r) => { v.onseeked = r; v.currentTime = cover.ms / 1000; });
  const c = document.createElement("canvas"); const s = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
  c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); URL.revokeObjectURL(v.src);
  return new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
}

// ---------- caption ----------
const caption = $("#caption");
caption.value = localStorage.getItem("cp.caption") || "";
function renderCounts() {
  const n = caption.value.length; localStorage.setItem("cp.caption", caption.value);
  const over = PLATFORMS.filter((p) => n > p.limit && state.selected.has(p.key)).map((p) => p.name.split(" ")[0]);
  const title = state.selected.has("youtube") ? (caption.value.split("\n").find((l) => l.trim()) || "").length : 0;
  let msg = `${n.toLocaleString()}`;
  if (title > 100) msg += ` · YouTube title cut at 100`;
  if (over.length) msg += ` · too long for ${over.join(", ")}`;
  $("#counts").textContent = msg; $("#counts").classList.toggle("over", over.length > 0 || title > 100);
  const lines = caption.value.split("\n"); const first = lines.findIndex((l) => l.trim());
  $("#capTitle").textContent = first >= 0 ? lines[first].trim() : "";
  $("#capBody").textContent = first >= 0 ? lines.slice(first + 1).join("\n").trim() : "";
  caption.style.height = "auto"; caption.style.height = Math.min(Math.max(caption.scrollHeight, 66), 120) + "px";
}
caption.addEventListener("input", renderCounts); renderCounts();

// ---------- caption writing (optional; shows only when the server has a model configured) ----------
async function writeCaptionFlow() {
  const brief = $("#briefText").value.trim();
  if (!brief) { $("#briefText").focus(); return; }
  $("#briefGo").disabled = true; $("#briefGo").textContent = "…";
  try {
    const r = await fetch("/api/caption", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ brief, current: caption.value }) });
    const data = await r.json(); if (!r.ok) throw new Error(data.error || "Couldn't write a caption");
    caption.value = data.caption; renderCounts(); $("#brief").hidden = true; caption.focus();
  } catch (e) { toast(e.message); }
  $("#briefGo").disabled = false; $("#briefGo").textContent = "Go";
}
$("#writeBtn").addEventListener("click", () => { const b = $("#brief"); b.hidden = !b.hidden; if (!b.hidden) $("#briefText").focus(); });
$("#briefGo").addEventListener("click", writeCaptionFlow);
$("#briefText").addEventListener("keydown", (e) => { if (e.key === "Enter") writeCaptionFlow(); if (e.key === "Escape") $("#brief").hidden = true; });

// ---------- post ----------
function updatePostButton() {
  const n = [...state.selected].filter((k) => state.status?.platforms?.[k]?.connected).length;
  $("#post").disabled = state.busy || !state.file || n === 0;
  $("#post").textContent = state.busy ? "Posting…" : "Post";
}
$("#post").addEventListener("click", async () => {
  const platforms = [...state.selected].filter((k) => state.status?.platforms?.[k]?.connected);
  const fd = new FormData();
  fd.append("video", state.file); fd.append("caption", caption.value);
  fd.append("platforms", JSON.stringify(platforms));
  fd.append("options", JSON.stringify({ ...opts, all: { durationSec: state.durationSec, coverMs: cover.ms } }));
  const coverBlob = await captureCover(); if (coverBlob) fd.append("cover", coverBlob, "cover.jpg");
  state.busy = true; state.open.clear();
  state.results = Object.fromEntries(platforms.map((k) => [k, { state: "running", step: "Uploading" }]));
  renderPlatforms();
  let data;
  try {
    const r = await fetch("/api/post", { method: "POST", body: fd }); data = await r.json();
    if (!r.ok) throw new Error(data.error || "Upload failed");
  } catch (e) { state.busy = false; state.results = null; toast(e.message); renderPlatforms(); return; }
  pollJob(data.id);
});
async function pollJob(id) {
  const job = await (await fetch(`/api/jobs/${id}`)).json();
  state.results = job.results; renderPlatforms();
  if (!job.finishedAt) return setTimeout(() => pollJob(id), 2000);
  state.busy = false; updatePostButton();
  const bad = Object.values(job.results).filter((r) => r.state === "error").length;
  toast(bad ? `Finished with ${bad} problem${bad > 1 ? "s" : ""}` : "Posted");
}

localStorage.removeItem("cp.recent");

// ---------- background ----------
const water = mountWater($("#water"), localStorage.getItem("cp.theme") || "ocean");
function applyTheme(k) {
  localStorage.setItem("cp.theme", k); water.setTheme(k);
  document.querySelector(".stage").classList.toggle("light", k === "none");
  paintPost(k); renderThemeMenu();
}
function paintPost(k) {
  const t = THEMES[k]; const btn = $("#post");
  if (t && t.mode >= 0) { btn.style.background = t.swatch; btn.classList.add("themed"); } else { btn.style.background = ""; btn.classList.remove("themed"); }
}
function renderThemeMenu() {
  const cur = localStorage.getItem("cp.theme") || "ocean";
  $("#bgPop").innerHTML = Object.entries(THEMES).map(([k, t]) => `<button type="button" data-theme="${k}" aria-pressed="${k === cur}"><span class="sw" style="background:${t.swatch}"></span>${t.label}</button>`).join("");
  $("#bgPop").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { applyTheme(b.dataset.theme); closeMenu(); }));
}
const closeMenu = () => { $("#bgPop").hidden = true; $("#bgBtn").setAttribute("aria-expanded", "false"); };
$("#bgBtn").addEventListener("click", (e) => { e.stopPropagation(); const open = $("#bgPop").hidden; $("#bgPop").hidden = !open; $("#bgBtn").setAttribute("aria-expanded", String(open)); });
document.addEventListener("click", (e) => { if (!e.target.closest(".bgmenu")) closeMenu(); });
document.querySelector(".stage").classList.toggle("light", (localStorage.getItem("cp.theme") || "ocean") === "none");
paintPost(localStorage.getItem("cp.theme") || "ocean");
renderThemeMenu();

// ---------- init ----------
loadStatus();
const q = new URLSearchParams(location.search);
if (q.get("connected")) { toast(`${q.get("connected")} connected`); history.replaceState({}, "", "/"); }
