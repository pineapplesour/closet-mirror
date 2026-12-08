import { db } from "./lib/db.js";
import { api, judge } from "./lib/api.js";
import { prepareJpeg, garmentColor, sha16 } from "./lib/image.js";
import { PALETTE, hex, nameColor } from "./lib/color.js";
import { planOutfits, analyzeCandidate, findGaps, layerOrder, gradeOutfit, kindOf, KINDS, CATEGORIES } from "./lib/planner.js";
import { runChain, costOf, retryStep, acceptStep } from "./lib/chain.js";

// ---------- state ----------
const S = {
  tab: "today",
  closet: [],
  looks: [],
  profile: null, // { id:"profile", key, blob, consent, sample?, clothsyId?, clothsyExpires? }
  status: null,
  ctx: { tempC: 16, rain: false, occasion: "casual", place: null },
  candidate: null, // item being considered on the "Buy?" tab
  shop: [],
};
const today = () => new Date().toISOString().slice(0, 10);
const $app = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const urls = new Map();
const blobUrl = (key, blob) => {
  if (!blob) return "";
  const hit = urls.get(key);
  if (hit && hit.blob === blob) return hit.url;
  if (hit) URL.revokeObjectURL(hit.url);
  const url = URL.createObjectURL(blob);
  urls.set(key, { blob, url });
  return url;
};
const CAT_LABEL = { top: "Tops", bottom: "Bottoms", dress: "Dresses", outer: "Outerwear" };
const WARMTH = ["Light", "Mid", "Warm"];
const FORMALITY = ["Casual", "Smart", "Dressy"];

function toast(msg, ms = 2600) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast";
  t.setAttribute("role", "status");
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

// ---------- boot ----------
async function boot() {
  const jc = new URLSearchParams(location.search).get("judge");
  if (jc) { judge.set(jc.trim()); history.replaceState(null, "", location.pathname + location.hash); }
  S.closet = await db.all("items");
  S.looks = (await db.all("looks")).sort((a, b) => b.at.localeCompare(a.at));
  S.profile = (await db.get("kv", "profile")) || null;
  S.ctx = { ...S.ctx, ...(await db.getKV("ctx", {})) };
  S.tab = location.hash.slice(1) || (S.closet.length ? "today" : "closet");
  render();
  api.status().then((s) => { S.status = s; render(); }).catch(() => {});
  fetch("/samples/shop.json").then((r) => r.json()).then((s) => { S.shop = s; if (S.tab === "buy") render(); }).catch(() => {});
}
window.addEventListener("hashchange", () => { S.tab = location.hash.slice(1) || "today"; render(); window.scrollTo(0, 0); });

// ---------- render ----------
function render() {
  const view = { today: viewToday, closet: viewCloset, buy: viewBuy, looks: viewLooks, me: viewMe }[S.tab] || viewToday;
  $app.innerHTML = header() + view() + tabs();
}

function header() {
  const st = S.status;
  const pill = !st ? `<span class="pill">…</span>`
    : st.mock ? `<span class="pill">Offline demo</span>`
    : `<span class="pill live" title="Live try-ons left for you today"><span class="dot"></span>${st.visitorLeft} free try-on${st.visitorLeft === 1 ? "" : "s"} left${st.judge ? " · judge" : ""}</span>`;
  return `<header class="top"><div class="brand"><img src="/icon.svg" alt="" />Closet Mirror</div>${pill}</header>`;
}

const ICONS = {
  today: '<path d="M12 3v2M12 19v2M5 12H3M21 12h-2M6.3 6.3 4.9 4.9M19.1 19.1l-1.4-1.4M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
  closet: '<path d="M8 4 4 7l2 3 2-1v11h8V9l2 1 2-3-4-3c-.5 1.5-2 2.5-4 2.5S8.5 5.5 8 4z" fill="currentColor"/>',
  buy: '<path d="M6 8h12l-1 12H7L6 8z" fill="currentColor"/><path d="M9 8a3 3 0 0 1 6 0" stroke="currentColor" stroke-width="2" fill="none"/>',
  looks: '<rect x="5" y="3" width="14" height="18" rx="3" fill="currentColor"/><path d="M9 15l3-4 3 4" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
  me: '<circle cx="12" cy="8" r="4" fill="currentColor"/><path d="M4 21c1-4.5 4.5-6.5 8-6.5s7 2 8 6.5" fill="currentColor"/>',
};
function tabs() {
  const items = [["today", "Today"], ["closet", "Closet"], ["buy", "Buy?"], ["looks", "Looks"], ["me", "Me"]];
  return `<nav class="tabs" aria-label="Main">${items.map(([k, l]) =>
    `<button data-go="${k}" ${S.tab === k ? 'aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>${l}</button>`).join("")}</nav>`;
}

function itemImg(it, cls = "") {
  return `<img class="${cls}" src="${blobUrl("item:" + it.id, it.blob) || esc(it.src || "")}" alt="${esc(it.title)}" loading="lazy" />`;
}

// ---------- Today ----------
function viewToday() {
  if (!S.closet.length) {
    return `<h1>What should I wear today?</h1><p class="sub">Add a few clothes you own and Closet Mirror plans outfits for today's weather, then shows them on you.</p>
      <div class="section"><div class="empty"><div class="em">👕</div>Your closet is empty.</div>
      <button class="btn" data-go="closet">Add my clothes</button>
      <div style="height:8px"></div><button class="btn secondary" data-act="sample-closet">Try with a sample closet</button></div>`;
  }
  const outfits = planOutfits(S.closet, { ...S.ctx, today: today() }, 5);
  const c = S.ctx;
  return `<h1>Here's what works today</h1>
  <p class="sub">${S.closet.length} pieces in your closet · ranked for weather, occasion, colour and what you haven't worn lately.</p>
  <div class="section">
    <div class="weather">
      <div style="font-size:34px">${c.rain ? "🌧️" : c.tempC < 8 ? "🥶" : c.tempC > 24 ? "☀️" : "⛅"}</div>
      <div style="flex:1">
        <div class="spread"><span class="temp">${Math.round(c.tempC)}°C</span>
          <button class="btn xs ghost" data-act="locate">${c.place ? "📍 " + esc(c.place) : "Use my weather"}</button></div>
        ${c.place ? `<div class="muted" style="font-size:11px">Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a></div>` : ""}
        <input type="range" min="-10" max="35" step="1" value="${c.tempC}" data-ctx="tempC" aria-label="Temperature" />
      </div>
    </div>
    <div class="row" style="margin-top:12px;gap:8px">
      <button class="chip" style="flex:none" data-ctx-toggle="rain" aria-pressed="${!!c.rain}">☔ Rain</button>
      <div class="seg" style="flex:1" role="group" aria-label="Occasion">
        ${["casual", "work", "evening"].map((o) => `<button data-occ="${o}" aria-pressed="${c.occasion === o}">${o[0].toUpperCase() + o.slice(1)}</button>`).join("")}
      </div>
    </div>
  </div>
  ${outfits.length ? outfits.map(outfitCard).join("") : `<div class="section"><div class="empty">Add at least one top and one bottom (or a dress) to get outfits.</div><button class="btn" data-go="closet">Open closet</button></div>`}`;
}
function outfitCard(o, i) {
  const g = gradeOutfit(o);
  const ids = o.items.map((x) => x.id).join(",");
  return `<article class="outfit">
    <div class="collage" style="--n:${o.items.length}">${layerOrder(o.items).map((it) => itemImg(it)).join("")}</div>
    <div class="body">
      <div class="spread"><h3>${i === 0 ? "Top pick" : "Option " + (i + 1)}</h3><span class="score grade-${g.grade.toLowerCase()}" title="Great: every factor good. Good: none weak. OK: one weak. Stretch: more than one.">${g.grade}</span></div>
      <div class="muted" style="margin-top:4px">${layerOrder(o.items).map((x) => esc(x.title)).join(" + ")}</div>
      <ul class="reasons">${o.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
      <div class="factors">${g.factors.map((f) => `<span class="factor ${f.level}">${f.level === "good" ? "✓" : f.level === "fair" ? "~" : "✗"} ${f.label}</span>`).join("")}</div>
      <div class="row" style="margin-top:16px">
        <button class="btn" data-try="${ids}">See it on me</button>
        <button class="btn ghost sm" style="height:56px;white-space:nowrap" data-wore="${ids}" title="Log this outfit as worn today">Wore it</button>
      </div>
    </div></article>`;
}

// ---------- Closet ----------
function viewCloset() {
  const gaps = S.closet.length >= 3 ? findGaps(S.closet) : null;
  const groups = CATEGORIES.map((c) => [c, S.closet.filter((i) => i.category === c)]);
  return `<h1>My closet</h1><p class="sub">Snap the clothes you already own. Colour is read from the photo; everything stays on this device.</p>
  ${gaps && gaps.ideas[0]?.added ? `<div class="section">
    <div class="muted">Smart gap finder</div>
    <h2 style="margin-top:4px">A ${esc(gaps.ideas[0].color)} ${gaps.ideas[0].category === "outer" ? "layer" : esc(gaps.ideas[0].category)} would add ${gaps.ideas[0].added} ${gaps.ideas[0].category === "outer" ? "layered outfits" : "outfits"}</h2>
    <p class="muted" style="margin:6px 0 12px">Your closet makes ${gaps.base} outfits where colours and dress level agree (top + bottom, or a dress). Before buying anything, here's what would stretch your closet furthest:</p>
    ${gaps.ideas.map((g) => `<div class="li"><span class="swatch" style="width:28px;height:28px;background:${hex(g.rgb)}"></span><div class="grow"><div class="t">${esc(g.color)} ${esc(g.category)}</div><div class="s">+${g.added} ${g.category === "outer" ? "layered outfits" : "outfits"}</div></div></div>`).join("")}
  </div>` : ""}
  <div class="section">
    ${S.closet.length ? "" : `<div class="empty"><div class="em">🧺</div>Start with 5-10 everyday pieces:<br/>a few tops, a couple of bottoms, a jacket.</div>
      <button class="btn secondary" data-act="sample-closet" style="margin-bottom:16px">Load a sample closet</button>`}
    ${groups.map(([c, list]) => `<div class="cat-title">${CAT_LABEL[c]} <span class="muted">${list.length || ""}</span></div>
      <div class="grid">${list.map((it) => `<button class="tile" data-edit="${it.id}">${it.engineMiss ? `<span class="miss" title="The try-on engine misplaced this photo">!</span>` : ""}${itemImg(it)}<div class="cap"><span class="swatch" style="background:${hex(it.color.rgb)}"></span><span>${esc(it.title)}</span></div></button>`).join("")}
      <button class="tile add" data-add="${c}"><b>+</b>Add</button></div>`).join("")}
  </div>`;
}

// ---------- Buy? ----------
function viewBuy() {
  const cand = S.candidate;
  let analysis = "";
  if (cand && S.closet.length) {
    const a = analyzeCandidate(S.closet, cand, { price: cand.price });
    S.lastAnalysis = a;
    analysis = `<div class="section">
      <div class="row">${itemImg(cand, "photo")}<div><div class="muted">${esc(CAT_LABEL[cand.category])} · <span class="swatch" style="display:inline-block;vertical-align:-2px;background:${hex(cand.color.rgb)}"></span> ${esc(cand.color.name)}</div>
      <h2 style="margin-top:4px">${esc(cand.title)}</h2>${cand.price ? `<div class="muted">$${esc(cand.price)}</div>` : ""}
      <button class="link" data-act="clear-cand" style="margin-top:6px">Choose another</button></div></div>
      <div class="kpis">
        <div class="kpi"><b>+${a.unlocked}</b><span>${cand.category === "outer" ? "outfits it layers over" : "new outfits"}</span></div>
        <div class="kpi"><b>${a.partners.length}/${S.closet.length}</b><span>pieces it pairs with</span></div>
        <div class="kpi"><b>${a.costPerOutfit ? "$" + a.costPerOutfit.toFixed(0) : "-"}</b><span>per outfit</span></div>
      </div>
      <div class="verdict ${a.tone}" style="margin-top:14px">${a.tone === "buy" ? "👍 " : a.tone === "maybe" ? "🤔 " : "✋ "}${esc(a.verdict)}</div>
      ${a.duplicates.length ? `<div class="cat-title">Similar pieces you already own</div><div class="hscroll">${a.duplicates.map((d) => `<div class="tile">${itemImg(d.item)}<div class="cap"><span>${esc(d.item.title)}</span></div></div>`).join("")}</div>` : ""}
      ${a.partners.length ? `<div class="cat-title">Goes with</div><div class="hscroll">${a.partners.slice(0, 10).map((p) => `<div class="tile">${itemImg(p)}<div class="cap"><span>${esc(p.title)}</span></div></div>`).join("")}</div>` : ""}
      ${a.bestNew ? `<div style="height:16px"></div>
        <button class="btn" data-try="${a.bestNew.items.map((x) => x.id).join(",")}" data-with-cand="1">See it on me with my clothes</button>
        <p class="muted" style="text-align:center;margin:8px 0 0">Styled with your ${esc(a.bestNew.items.filter((x) => x !== cand).map((x) => x.title.toLowerCase()).join(" and "))} - before you buy.</p>` : ""}
      ${a.tone !== "skip" ? `<div style="height:8px"></div><button class="btn ghost" data-act="keep-cand">I bought it - add to my closet</button>` : ""}
    </div>`;
  }
  return `<h1>Should I buy it?</h1><p class="sub">Before you check out, see how many outfits a new piece really adds to what you own - and try it on with your own clothes.</p>
  ${!S.closet.length ? `<div class="section"><div class="empty">This works best with your closet filled in.</div><button class="btn secondary" data-act="sample-closet">Load a sample closet</button></div>` : ""}
  ${analysis || `<div class="section">
    <h3>Something you're considering</h3>
    <p class="muted" style="margin:4px 0 14px">Upload a product photo or screenshot from any store.</p>
    <button class="btn" data-add="top" data-cand="1">Upload a product photo</button>
    ${S.shop.length ? `<div class="cat-title" style="margin-top:20px">Or pick from the sample shop</div>
      <div class="hscroll">${S.shop.map((p, i) => `<button class="tile" data-shop="${i}"><img src="${esc(p.src)}" alt="${esc(p.title)}" loading="lazy"/><div class="cap"><span>$${p.price} · ${esc(p.title)}</span></div></button>`).join("")}</div>` : ""}
  </div>`}`;
}

// ---------- Looks ----------
function viewLooks() {
  if (!S.looks.length) return `<h1>My looks</h1><div class="section"><div class="empty"><div class="em">🪞</div>Looks you try on are saved here, so you can compare them and come back without using another try-on.</div><button class="btn" data-go="today">Find an outfit</button></div>`;
  return `<h1>My looks</h1><p class="sub">${S.looks.length} saved. Tap one to compare it with your photo or another look.</p>
  <div class="section flat"><div class="looks">${S.looks.map((l) => `<button class="look" data-look="${l.id}">
    <img src="${blobUrl("look:" + l.id, l.blob)}" alt="AI-generated try-on: ${esc(l.title)}" loading="lazy"/>
    <div class="cap"><span class="badge ai">AI</span> ${esc(l.title)}${l.worn?.length ? `<br/><span class="muted">Worn ${l.worn.length}×</span>` : ""}</div></button>`).join("")}</div></div>`;
}

// ---------- Me ----------
function viewMe() {
  const p = S.profile, st = S.status;
  return `<h1>Me</h1>
  <div class="section">
    <h3>Your try-on photo</h3>
    <p class="muted" style="margin:4px 0 14px">One clear, full-length photo of you, facing the camera. It is re-encoded on your phone (location data removed) and only sent to the try-on service when you start a try-on.</p>
    <div class="row">
      ${p?.blob ? `<img class="photo" src="${blobUrl("profile", p.blob)}" alt="Your photo"/>` : `<div class="photo" style="display:grid;place-items:center;font-size:36px">🧍</div>`}
      <div class="stack" style="flex:1">
        <button class="btn sm" data-act="photo">${p?.blob ? "Change photo" : "Add my photo"}</button>
        <button class="btn sm secondary" data-act="sample-model">Use a sample model</button>
        ${p?.blob ? `<button class="link" data-act="del-photo">Remove photo</button>` : ""}
      </div>
    </div>
  </div>
  <div class="section">
    <h3>How Closet Mirror uses the Clothsy AI try-on API</h3>
    <ul class="reasons">
      <li>Your photo is uploaded once (<code>POST /images</code>) and its id is reused for every garment for 24 hours.</li>
      <li>Outfits are layered step by step: bottom, then top, then jacket. Each result is fed back as the next person image (<code>POST /tryons</code>, polled with <code>GET /tryons/{id}</code>).</li>
      <li>Every step is cached, so outfits that share a piece share the paid step. Retries reuse the same Idempotency-Key, so you're never charged twice.</li>
      <li>Results are kept on this device byte-for-byte, so the AI label inside each file survives.</li>
    </ul>
    ${st ? `<div class="note">${st.mock ? "Running without an API key: try-ons are simulated." : `Demo credits left: <b>${st.credits ?? "?"}</b> · your live try-ons today: <b>${st.visitorLeft}</b>${st.judge ? " (judge access)" : ""}. Pre-made sample looks are free.`}</div>` : ""}
  </div>
  <div class="section">
    <h3>Judge access</h3>
    <p class="muted" style="margin:4px 0 12px">Public live try-ons are capped so the shared credits last through judging. Judges have a code in the testing instructions.</p>
    ${judge.get() ? `<div class="row"><div class="grow"><b>${st?.judge ? "Judge code active" : "Code saved - checking…"}</b></div><button class="link" data-act="judge-clear">Remove</button></div>`
      : `<div class="row"><input id="judge-code" class="input" autocomplete="off" placeholder="Judge code" style="flex:1"/><button class="btn sm" style="width:auto;padding:0 18px" data-act="judge-save">Use</button></div>`}
  </div>
  <div class="section">
    <h3>Privacy</h3>
    <p class="muted" style="margin:6px 0 12px">Closet photos, your photo, looks and wear history live in this browser only. Photos sent for a try-on go to Clothsy AI, which deletes uploaded files within 35 days. Never use photos of anyone under 18 or anyone who hasn't agreed.</p>
    <button class="btn ghost" data-act="wipe">Delete everything on this device</button>
  </div>
  <div class="section">
    <h3>Sources</h3>
    <ul class="reasons">
      <li>Try-on images: Clothsy AI. Each result is AI-generated and carries the service's AI label.</li>
      <li>Sample models (Ava, Marisol, Nia, Dev) are AI-generated with FLUX.1-schnell. They are not real people.</li>
      <li>Sample garment photos: Wikimedia Commons, mostly Museum Rotterdam (CC BY-SA). <a href="/samples/ATTRIBUTION.md" target="_blank" rel="noopener">Full credits</a></li>
      <li>Weather: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0), only when you tap "Use my weather".</li>
    </ul>
  </div>`;
}

// ---------- sheets ----------
function sheet(html, onMount) {
  const s = document.createElement("div");
  s.className = "scrim";
  s.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${html}</div>`;
  s.addEventListener("click", (e) => { if (e.target === s) close(); });
  const close = () => { s.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  document.body.appendChild(s);
  onMount?.(s.querySelector(".sheet"), close);
  return close;
}

function pickFile({ capture } = {}) {
  return new Promise((resolve) => {
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/jpeg,image/png,image/webp,image/heic";
    if (capture) inp.capture = capture;
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });
}

async function addItemSheet(category = "top", existing = null, { candidate = false, presetBlob = null, preset = {} } = {}) {
  let blob = existing?.blob || presetBlob;
  if (!blob) {
    const f = await pickFile();
    if (!f) return;
    blob = (await prepareJpeg(f)).blob;
  }
  // Sample-shop items carry their catalogue colour; anything uploaded is read from the photo.
  const read = existing?.color || preset.rgb ? null : await garmentColor(blob);
  const color = existing?.color || (preset.rgb ? { rgb: preset.rgb, ...nameColor(preset.rgb) } : { rgb: read.rgb, name: read.name, neutral: read.neutral });
  // Other big colours in the photo, offered as one tap: on busy backgrounds the first reading can be
  // the door or the hanger (tools/color-photo-data.md).
  const choices = read?.choices?.length > 1 ? read.choices : [];
  // photoRgb = the colour as read from the photo (what the try-on engine sees). It stays as read even if
  // the user corrects the colour name below; the colour check after a try-on compares against it.
  const photoRgb = existing?.photoRgb || preset.photoRgb || (preset.rgb ? null : color.rgb);
  const it = existing ? { ...existing } : {
    id: preset.id || "it-" + (await sha16(blob)), title: preset.title || "", category: preset.category || category, color, photoRgb,
    warmth: preset.warmth || 2, formality: preset.formality || 1, price: preset.price || null, blob, wears: [], added: today(),
  };
  const opts = (name, labels, val, offset = 1) => `<div class="seg" role="group">${labels.map((l, i) => `<button type="button" data-f="${name}" data-v="${i + offset}" aria-pressed="${val === i + offset}">${l}</button>`).join("")}</div>`;
  const draw = (root) => {
    root.querySelector(".form").innerHTML = `
      <div class="row">${itemImg(it, "photo")}<div style="flex:1">
        <div class="muted">Detected colour</div>
        <div class="row" style="margin-top:6px"><span class="swatch" style="width:28px;height:28px;background:${hex(it.color.rgb)}"></span><b>${esc(it.color.name)}</b></div>
        ${choices.length ? `<div class="muted" style="margin-top:8px;font-size:13px">Or one of these from the photo:</div><div class="chips" style="margin-top:6px">${choices.map((rgb, i) => `<button type="button" class="chip" style="height:32px;padding:0 10px;font-size:12px" data-choice="${i}" aria-pressed="${hex(rgb) === hex(it.color.rgb)}"><span class="swatch" style="width:18px;height:18px;background:${hex(rgb)}"></span>${esc(nameColor(rgb).name)}</button>`).join("")}</div>` : ""}
        <details style="margin-top:8px"><summary class="link" style="font-size:13px">Not right?</summary>
          <div class="chips" style="margin-top:8px">${PALETTE.map((p) => `<button type="button" class="chip" style="height:28px;padding:0 10px;font-size:12px" data-color="${p.name}"><span class="swatch" style="background:${hex(p.rgb)}"></span>${p.name}</button>`).join("")}</div>
        </details></div></div>
      <label class="field" for="f-title">Name</label>
      <input id="f-title" class="input" maxlength="60" placeholder="e.g. Navy crew-neck sweater" value="${esc(it.title)}" />
      <label class="field">Type</label>
      <div class="seg" role="group">${CATEGORIES.map((c) => `<button type="button" data-f="category" data-v="${c}" aria-pressed="${it.category === c}">${CAT_LABEL[c].replace("Outerwear", "Outer")}</button>`).join("")}</div>
      ${Object.keys(KINDS[it.category] || {}).length > 1 ? `<label class="field">Kind <span class="muted" style="font-weight:400">· "Buy?" only calls two pieces duplicates if they're the same kind</span></label>
      <div class="seg" role="group">${Object.entries(KINDS[it.category]).map(([k, l]) => `<button type="button" data-f="kind" data-v="${k}" aria-pressed="${kindOf(it) === k}">${l.replace(" or ", " / ")}</button>`).join("")}</div>` : ""}
      <label class="field">Warmth</label>${opts("warmth", WARMTH, it.warmth)}
      <label class="field">Style</label>${opts("formality", FORMALITY, it.formality)}
      ${candidate ? `<label class="field" for="f-price">Price (optional)</label><input id="f-price" class="input" inputmode="decimal" placeholder="$" value="${esc(it.price ?? "")}" />` : ""}
      <div style="height:18px"></div>
      <button class="btn" data-save>${candidate ? "Check this piece" : existing ? "Save" : "Add to closet"}</button>
      ${existing ? `<div style="height:8px"></div>${it.engineMiss ? `<div class="warn-note">⚠ The try-on engine put this piece in the wrong place. Retrying the same photo didn't help in our tests; a different photo might.</div>` : ""}<button class="btn ghost" data-replace-photo>Replace photo</button><div style="height:8px"></div><button class="btn ghost" data-del>Remove from closet</button>` : ""}`;
  };
  sheet(`<h2>${candidate ? "The piece you're considering" : existing ? "Edit piece" : "Add a piece"}</h2><div class="form"></div>`, (root, close) => {
    draw(root);
    root.addEventListener("click", async (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      it.title = root.querySelector("#f-title")?.value.trim() || it.title;
      if (t.dataset.f) {
        const v = ["category", "kind"].includes(t.dataset.f) ? t.dataset.v : Number(t.dataset.v);
        it[t.dataset.f] = v;
        if (t.dataset.f === "category") it.kind = undefined; // re-read from the name for the new type
        draw(root);
      } else if (t.dataset.choice) {
        // A colour picked from the photo's own colours is a better reading of the photo, so the
        // colour check after a try-on uses it too.
        const rgb = choices[+t.dataset.choice];
        it.color = { rgb, ...nameColor(rgb) };
        it.photoRgb = rgb;
        draw(root);
      } else if (t.dataset.color) {
        const p = PALETTE.find((x) => x.name === t.dataset.color);
        it.color = { rgb: p.rgb, name: p.name, neutral: p.neutral };
        draw(root);
      } else if ("save" in t.dataset) {
        if (!it.title) it.title = `${it.color.name[0].toUpperCase() + it.color.name.slice(1)} ${it.category === "outer" ? "jacket" : it.category}`;
        if (candidate) {
          const pr = parseFloat(root.querySelector("#f-price")?.value);
          it.price = Number.isFinite(pr) ? pr : null;
          it.candidate = true;
          S.candidate = it;
          close();
          location.hash = "buy";
          render();
          return;
        }
        await db.put("items", it);
        S.closet = await db.all("items");
        close();
        render();
        toast(existing ? "Saved" : `Added ${it.title}`);
      } else if ("replacePhoto" in t.dataset) {
        if (await replacePhoto(it)) { close(); render(); toast("Photo replaced"); }
      } else if ("del" in t.dataset) {
        await db.del("items", it.id);
        S.closet = await db.all("items");
        close();
        render();
      }
    });
  });
}

/**
 * New photo for a piece the engine misplaced. The colour is read again, uploaded ids are dropped and
 * the piece gets a new rev, so every look with it is made again from the new photo (chain.js stepRef).
 */
async function replacePhoto(it) {
  const f = await pickFile();
  if (!f) return false;
  const blob = (await prepareJpeg(f)).blob;
  const read = await garmentColor(blob);
  Object.assign(it, { blob, rev: await sha16(blob), photoRgb: read.rgb, color: { rgb: read.rgb, name: read.name, neutral: read.neutral } });
  delete it.clothsyId; delete it.clothsyExpires; delete it.engineMiss;
  if (it.candidate) S.candidate = it;
  else { await db.put("items", it); S.closet = await db.all("items"); }
  return true;
}

async function ensurePhoto() {
  if (S.profile?.blob && S.profile.consent) return true;
  await photoSheet();
  return !!(S.profile?.blob && S.profile.consent);
}

function photoSheet() {
  return new Promise((resolve) => {
    let chosen = null;
    sheet(`<h2>Add your photo</h2>
      <p class="muted" style="margin:6px 0 14px">Full-length, facing the camera, one person, good light. Fitted clothes give the best results.</p>
      <div class="row"><div class="photo" id="pv" style="display:grid;place-items:center;font-size:36px">🧍</div>
        <div class="stack" style="flex:1"><button class="btn sm" data-pick>Choose photo</button><button class="btn sm ghost" data-cam>Take photo</button></div></div>
      <div style="height:14px"></div>
      <label class="check"><input type="checkbox" id="consent" /><span>This is a photo of me, or of an adult (18+) who agreed to it being used for a virtual try-on. I have the right to use it.</span></label>
      <div style="height:14px"></div><button class="btn" data-ok disabled>Use this photo</button>`, (root, close) => {
      const ok = root.querySelector("[data-ok]");
      const sync = () => { ok.disabled = !(chosen && root.querySelector("#consent").checked); };
      root.querySelector("#consent").addEventListener("change", sync);
      root.addEventListener("click", async (e) => {
        const t = e.target.closest("button");
        if (!t) return;
        if ("pick" in t.dataset || "cam" in t.dataset) {
          const f = await pickFile({ capture: "cam" in t.dataset ? "user" : undefined });
          if (!f) return;
          chosen = (await prepareJpeg(f)).blob;
          root.querySelector("#pv").outerHTML = `<img class="photo" id="pv" src="${URL.createObjectURL(chosen)}" alt="Your photo"/>`;
          sync();
        } else if ("ok" in t.dataset) {
          S.profile = { id: "profile", key: "me-" + (await sha16(chosen)), blob: chosen, consent: true, consentAt: new Date().toISOString(), store: "kv" };
          await db.put("kv", S.profile);
          close();
          render();
          resolve();
        }
      });
      const obs = new MutationObserver(() => { if (!document.body.contains(root)) { obs.disconnect(); resolve(); } });
      obs.observe(document.body, { childList: true });
    });
  });
}

async function useSampleModel() {
  const models = await fetch("/samples/people.json").then((r) => r.json()).catch(() => []);
  if (!models.length) return toast("No sample model available.");
  const pick = await new Promise((resolve) => {
    sheet(`<h2>Sample models</h2><p class="muted" style="margin:6px 0 14px">${esc(models[0].note || "")}</p>
      <div class="looks">${models.map((m, i) => `<button class="look" data-m="${i}"><img src="${esc(m.src)}" alt="${esc(m.name)}, AI-generated sample model"/><div class="cap"><span class="badge ai">AI</span> ${esc(m.name)}</div></button>`).join("")}</div>`, (root, close) => {
      root.addEventListener("click", (e) => { const t = e.target.closest("[data-m]"); if (t) { close(); resolve(models[+t.dataset.m]); } });
    });
  });
  const blob = await fetch(pick.src).then((r) => r.blob());
  S.profile = { id: "profile", key: pick.key, blob, consent: true, consentAt: pick.created, sample: true, store: "kv" };
  await db.put("kv", S.profile);
  render();
  toast(`Using ${pick.name}. Sample-closet looks are pre-made and free.`);
}

async function loadSampleCloset() {
  toast("Loading sample closet…");
  const list = await fetch("/samples/closet.json").then((r) => r.json());
  for (const s of list) {
    const blob = await fetch(s.src).then((r) => r.blob());
        // Sample wear history is relative to today, so the demo behaves the same whenever it's opened.
    const wears = (s.wornDaysAgo || []).map((d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10));
    await db.put("items", { ...s, color: { rgb: s.rgb, ...nameColor(s.rgb) }, blob, wears, sample: true });
  }
  S.closet = await db.all("items");
  if (!S.profile) await useSampleModelSilently();
  render();
  toast(`Added ${list.length} sample pieces`);
}
async function useSampleModelSilently() {
  const models = await fetch("/samples/people.json").then((r) => r.json()).catch(() => []);
  if (!models.length) return;
  const blob = await fetch(models[0].src).then((r) => r.blob());
  S.profile = { id: "profile", key: models[0].key, blob, consent: true, consentAt: models[0].created, sample: true, store: "kv" };
  await db.put("kv", S.profile);
}

// ---------- mirror (try-on) ----------
async function openMirror(ids, { withCandidate = false } = {}) {
  const pool = withCandidate && S.candidate ? [...S.closet, S.candidate] : S.closet;
  const items = ids.split(",").map((id) => pool.find((x) => x.id === id)).filter(Boolean);
  if (!items.length) return;
  if (!(await ensurePhoto())) return;
  const person = S.profile;
  const order = layerOrder(items);
  const cost = await costOf(person, items);
  const title = order.map((x) => x.title).join(" + ");
  const state = order.map(() => ({ state: "todo", ms: 0 }));
  let finalBlob = null, error = null, running = false, suspect = null, suspectItem = null;
  const missed = order.filter((x) => x.engineMiss);

  sheet(`<div class="spread"><h2>Mirror</h2><span class="badge">${cost ? `${cost} try-on${cost > 1 ? "s" : ""}` : "Saved · free"}</span></div>
    <p class="muted" style="margin:4px 0 12px">${esc(title)}</p>
    <div class="mirror" id="mr"></div>
    <div class="ai-cap">AI-generated try-on. The real fit, colour and drape may differ.</div>
    <ol class="steps" id="steps"></ol><div id="err"></div><div id="actions" style="margin-top:14px"></div>`, (root, close) => {
    const mr = root.querySelector("#mr");
    const draw = () => {
      const before = blobUrl("profile", person.blob);
      const latest = [...state].reverse().find((s) => s.blob)?.blob;
      mr.innerHTML = `<img src="${before}" alt="Your photo before the try-on"/>` +
        (latest ? `<img class="after" src="${blobUrl("mirror-latest", latest)}" alt="AI-generated preview of you wearing ${esc(title)}"/><div class="handle"></div><input type="range" min="0" max="100" value="0" aria-label="Compare before and after"/>` : "") +
        (running ? `<div class="busy"></div>` : "");
      const rng = mr.querySelector("input");
      rng?.addEventListener("input", () => mr.style.setProperty("--cut", rng.value + "%"));
      root.querySelector("#steps").innerHTML = order.map((it, i) => {
        const s = state[i];
        const cls = s.state === "done" || s.state === "cached" ? "done" : s.state === "failed" ? "fail" : s.state === "suspect" ? "warn" : ["running", "uploading", "waiting", "checking"].includes(s.state) ? "run" : "";
        const label = { todo: "Waiting", checking: "Checking saved looks", uploading: "Sending photos", waiting: "Busy, retrying", running: "Dressing", done: s.checked ? "Done · placement checked" : "Done", cached: s.sample ? "Pre-made sample" : "Saved earlier", failed: "Failed", suspect: "Placement looks off" }[s.state];
        // Colour check never blocks: a different colour is shown next to the step so the user can judge.
        const c = s.color;
        const colourNote = !c?.known || !["done", "cached"].includes(s.state) ? ""
          : c.ok ? `<span class="cc ok" title="Difference ${c.delta} (limit 15)">✓ colour matches the garment photo</span>`
          : `<span class="cc off" title="Difference ${c.delta} (limit 15)"><span class="swatch" style="background:${hex(c.garment)}"></span>→<span class="swatch" style="background:${hex(c.worn)}"></span> colour came out different</span>`;
        return `<li class="${cls}"><span class="st">${cls === "done" ? "✓" : cls === "warn" ? "!" : i + 1}</span>${itemImg(it, "thumb")}<div><div>${esc(it.title)}</div><div class="muted">${label}</div>${colourNote ? `<div>${colourNote}</div>` : ""}</div><span class="ms">${s.ms ? (s.ms / 1000).toFixed(1) + "s" : ""}</span></li>`;
      }).join("");
      root.querySelector("#err").innerHTML = error ? `<div class="err">${esc(error)}</div>` : "";
      root.querySelector("#actions").innerHTML = finalBlob
        ? `<div class="row"><button class="btn" data-wore-now>I'm wearing this today</button><button class="btn ghost sm" style="height:56px" data-close>Done</button></div><p class="muted" style="text-align:center;margin-top:8px">Saved to Looks. Drag the image to compare.</p>`
        : running ? "" : suspect ? `<div class="row"><button class="btn" data-replace>New photo of this piece</button><button class="btn ghost sm" style="height:56px;white-space:nowrap" data-accept>Looks fine</button></div><p class="muted" style="text-align:center;margin-top:8px"><button class="link" data-retry>Retry the same photo anyway (1 try-on)</button></p>`
        : `${missed.length && cost ? `<div class="warn-note">⚠ ${esc(missed.map((x) => x.title).join(", "))}: the engine put ${missed.length > 1 ? "these" : "this"} in the wrong place before, and trying the same photo again didn't help in our tests. A different photo might.</div>` : ""}<button class="btn" data-run>${error ? "Try again" : missed.length && cost ? "Try anyway" : cost ? `Dress me (${cost} try-on${cost > 1 ? "s" : ""})` : "Show me"}</button>`;
    };
    const run = async () => {
      running = true; error = null; suspect = null; draw();
      try {
        const res = await runChain({
          person, items,
          onStep: (ev) => {
            state[ev.index] = { ...state[ev.index], state: ev.state, ms: ev.step?.ms ?? ev.ms ?? state[ev.index].ms, blob: ev.step?.blob || state[ev.index].blob, sample: ev.step?.sample, checked: !!ev.step?.placement?.ok, color: ev.step?.color };
            draw();
          },
        });
        finalBlob = res.final.blob;
        const look = { id: res.final.id, title, itemIds: order.map((x) => x.id), blob: finalBlob, at: new Date().toISOString(), worn: [], totalMs: res.steps.reduce((s, x) => s + (x.ms || 0), 0) };
        const old = await db.get("looks", look.id);
        await db.put("looks", old ? { ...old, blob: finalBlob } : look);
        S.looks = (await db.all("looks")).sort((a, b) => b.at.localeCompare(a.at));
        api.status().then((s) => { S.status = s; }).catch(() => {});
      } catch (e) {
        if (e.code === "PLACEMENT") {
          suspect = e.cacheKey;
          suspectItem = order[state.findIndex((s) => s.state === "suspect")];
          // Measured (tools/retry-data.md): retrying a misplaced garment photo fixed 0 of 9 attempts.
          error = `${e.message} The engine misread this garment photo. In our tests a retry of the same photo never fixed it (0 of 9), so a paid retry is unlikely to help. A different photo of the piece might (one on a hanger worked for us), or keep it if it looks right to you.`;
        } else {
          const i = state.findIndex((s) => !["done", "cached"].includes(s.state));
          if (i >= 0) state[i].state = "failed";
          error = friendly(e);
        }
      }
      running = false; draw();
    };
    root.addEventListener("click", async (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if ("run" in t.dataset) run();
      if ("retry" in t.dataset && suspect) { await retryStep(suspect); run(); }
      if ("accept" in t.dataset && suspect) { await acceptStep(suspect, suspectItem); run(); }
      if ("replace" in t.dataset && suspectItem) {
        if (await replacePhoto(suspectItem)) { close(); render(); openMirror(order.map((x) => x.id).join(","), { withCandidate }); }
      }
      if ("close" in t.dataset) { close(); render(); }
      if ("woreNow" in t.dataset) { await logWorn(order.map((x) => x.id), ids); close(); render(); }
    });
    draw();
    if (!cost) run();
  });
}

function friendly(e) {
  const m = {
    PERSON_PHOTO_REJECTED: "The try-on service needs a clear photo of exactly one adult. Try a full-length photo with good light (Me → Change photo).",
    GARMENT_REJECTED: "This item can't be tried on virtually. Try a photo of the garment on its own, on a plain background.",
    IMAGE_REJECTED: "That image can't be used for a try-on. Try a different photo.",
    DEMO_LIMIT: e.message, DEMO_CREDITS_LOW: e.message,
    INSUFFICIENT_CREDITS: "The demo has run out of try-on credits. Saved and sample looks still work.",
    NETWORK: "You seem to be offline.",
  };
  return m[e.code] || e.message || "Something went wrong.";
}

async function logWorn(itemIds) {
  const d = today();
  for (const id of itemIds) {
    const it = S.closet.find((x) => x.id === id);
    if (it && !it.wears?.includes(d)) { it.wears = [...(it.wears || []), d]; await db.put("items", it); }
  }
  const key = S.looks.find((l) => l.itemIds?.length === itemIds.length && l.itemIds.every((x) => itemIds.includes(x)));
  if (key && !key.worn.includes(d)) { key.worn.push(d); await db.put("looks", key); }
  S.closet = await db.all("items");
  toast("Logged. These pieces rest for a few days in your suggestions.");
}

function openLook(id) {
  const l = S.looks.find((x) => x.id === id);
  if (!l) return;
  const others = S.looks.filter((x) => x.id !== id);
  sheet(`<div class="spread"><h2>Look</h2><span class="badge ai">AI-generated</span></div>
    <p class="muted" style="margin:4px 0 12px">${esc(l.title)}</p>
    <div class="mirror" id="lm" style="--cut:50%"></div>
    <div class="ai-cap">Left: <span id="lbl">your photo</span> · Right: this look. Drag to compare.</div>
    ${others.length ? `<div class="cat-title">Compare with</div><div class="hscroll"><button class="tile" data-cmp="photo" aria-pressed="true"><img src="${blobUrl("profile", S.profile?.blob)}" alt="Your photo"/><div class="cap"><span>My photo</span></div></button>${others.map((o) => `<button class="tile" data-cmp="${o.id}"><img src="${blobUrl("look:" + o.id, o.blob)}" alt="${esc(o.title)}"/><div class="cap"><span>${esc(o.title)}</span></div></button>`).join("")}</div>` : ""}
    <div style="height:16px"></div>
    <div class="row"><button class="btn" data-wore-look>Wearing it today</button><a class="btn ghost sm" style="height:56px;text-decoration:none" download="closet-mirror-look.jpg" href="${blobUrl("look:" + l.id, l.blob)}">Save</a></div>
    <div style="height:8px"></div><button class="btn ghost" data-del-look>Delete look</button>`, (root, close) => {
    const m = root.querySelector("#lm");
    const show = (leftBlob, leftKey) => {
      m.innerHTML = `<img src="${blobUrl(leftKey, leftBlob)}" alt=""/><img class="after" src="${blobUrl("look:" + l.id, l.blob)}" alt="AI-generated try-on: ${esc(l.title)}"/><div class="handle"></div><input type="range" min="0" max="100" value="50" aria-label="Compare"/>`;
      m.style.setProperty("--cut", "50%");
      const r = m.querySelector("input");
      r.addEventListener("input", () => m.style.setProperty("--cut", r.value + "%"));
    };
    show(S.profile?.blob, "profile");
    root.addEventListener("click", async (e) => {
      const t = e.target.closest("button");
      if (!t) return;
      if (t.dataset.cmp) {
        root.querySelectorAll("[data-cmp]").forEach((b) => b.setAttribute("aria-pressed", b === t));
        if (t.dataset.cmp === "photo") { show(S.profile?.blob, "profile"); root.querySelector("#lbl").textContent = "your photo"; }
        else { const o = S.looks.find((x) => x.id === t.dataset.cmp); show(o.blob, "look:" + o.id); root.querySelector("#lbl").textContent = o.title; }
      }
      if ("woreLook" in t.dataset) { await logWorn(l.itemIds); close(); render(); }
      if ("delLook" in t.dataset) { await db.del("looks", l.id); S.looks = S.looks.filter((x) => x.id !== l.id); close(); render(); }
    });
  });
}

// ---------- weather ----------
async function locate() {
  if (!navigator.geolocation) return toast("Location isn't available here. Use the slider.");
  navigator.geolocation.getCurrentPosition(async (pos) => {
    try {
      const { latitude: lat, longitude: lon } = pos.coords;
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,precipitation,weather_code&timezone=auto`).then((x) => x.json());
      const code = r.current.weather_code;
      S.ctx.tempC = Math.round(r.current.temperature_2m);
      S.ctx.rain = r.current.precipitation > 0 || (code >= 51 && code <= 67) || (code >= 80 && code <= 82);
      S.ctx.place = (r.timezone || "").split("/").pop().replace(/_/g, " ") || "Here";
      await db.setKV("ctx", S.ctx);
      render();
    } catch { toast("Couldn't load the weather. Use the slider."); }
  }, () => toast("Location blocked. Use the slider instead."), { timeout: 8000 });
}

// ---------- events ----------
document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-go],[data-act],[data-add],[data-edit],[data-try],[data-wore],[data-occ],[data-ctx-toggle],[data-look],[data-shop]");
  if (!t || t.closest(".sheet")) return;
  const d = t.dataset;
  if (d.go) { location.hash = d.go; return; }
  if (d.occ) { S.ctx.occasion = d.occ; db.setKV("ctx", S.ctx); render(); return; }
  if (d.ctxToggle) { S.ctx[d.ctxToggle] = !S.ctx[d.ctxToggle]; db.setKV("ctx", S.ctx); render(); return; }
  if (d.add) return addItemSheet(d.add, null, { candidate: d.cand === "1" });
  if (d.edit) return addItemSheet(null, S.closet.find((x) => x.id === d.edit));
  if (d.try) return openMirror(d.try, { withCandidate: d.withCand === "1" });
  if (d.wore) { await logWorn(d.wore.split(",")); render(); return; }
  if (d.look) return openLook(d.look);
  if (d.shop) {
    const p = S.shop[+d.shop];
    const blob = await fetch(p.src).then((r) => r.blob());
    return addItemSheet(p.category, null, { candidate: true, presetBlob: blob, preset: p });
  }
  switch (d.act) {
    case "sample-closet": return loadSampleCloset();
    case "photo": return photoSheet();
    case "sample-model": return useSampleModel();
    case "del-photo": await db.del("kv", "profile"); S.profile = null; render(); return;
    case "locate": return locate();
    case "judge-save": {
      judge.set(document.getElementById("judge-code")?.value.trim() || "");
      S.status = await api.status().catch(() => S.status);
      render();
      return toast(S.status?.judge ? "Judge access on" : "That code didn't work");
    }
    case "judge-clear": judge.set(""); S.status = await api.status().catch(() => S.status); render(); return;
    case "clear-cand": S.candidate = null; render(); return;
    case "keep-cand": {
      const it = { ...S.candidate, candidate: undefined, added: today() };
      await db.put("items", it);
      S.closet = await db.all("items");
      S.candidate = null;
      location.hash = "closet";
      toast(`Added ${it.title} to your closet`);
      return;
    }
    case "wipe":
      if (!confirm("Delete your closet, photo, looks and history from this device?")) return;
      await db.wipe(); S.closet = []; S.looks = []; S.profile = null; S.candidate = null; render(); toast("Deleted"); return;
  }
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.ctx === "tempC") {
    S.ctx.tempC = Number(t.value);
    S.ctx.place = null;
    clearTimeout(S._tt);
    S._tt = setTimeout(() => { db.setKV("ctx", S.ctx); render(); }, 250);
    t.closest(".weather").querySelector(".temp").textContent = `${t.value}°C`;
  }
});

boot();
