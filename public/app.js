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

function describe(key, st) {
  if (!st.configured) return "Not set up yet. Add its keys to .env.";
  if (!st.connected) return "Needs connecting.";
  if (key === "tiktok") return st.mode === "direct" ? "Posts privately with your caption. You switch it to public in TikTok." : "Lands in your TikTok inbox. You paste the caption and post.";
  if (key === "youtube") return st.privacy === "public" ? "Posts publicly." : `Uploads as ${st.privacy || "private"}. You make it public in Studio.`;
  if (key === "facebook") return "Posts to your Page.";
  return "Posts to your profile.";
}

// ---- status / platform rows ----
async function loadStatus() {
  try { state.status = await (await fetch("/api/status")).json(); } catch { state.status = { platforms: {} }; }
  renderPlatforms();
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

    let detail = describe(p.key, st);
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
      trail = `<span class="trail"><a class="connect" href="/auth/${p.key}">Connect</a></span>`;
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
  if (!f) { preview.removeAttribute("src"); drop.classList.remove("has"); updatePostButton(); return; }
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
  };
  updatePostButton();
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
