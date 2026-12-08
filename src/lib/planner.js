// Outfit planning on top of what the user already owns.
// Pure functions: closet items in, ranked outfits and buy/skip analysis out.
//
// Item: { id, title, category: "top"|"bottom"|"outer"|"dress", color: { rgb, name, neutral },
//         warmth: 1..3, formality: 1..3, price?, wears?: ["YYYY-MM-DD", ...] }

import { harmony, deltaE, srgbToLab, PALETTE } from "./color.js";

export const CATEGORIES = ["top", "bottom", "dress", "outer"];
export const OCCASIONS = { casual: 1, work: 2, evening: 3 };
const GOOD = 0.8; // harmony threshold for "this works"

/** Warmth an outfit should add up to for a given temperature (top+bottom ~ 2-4, outer adds 1-3). */
export function warmthTarget(tempC) {
  if (tempC == null) return 4;
  if (tempC >= 25) return 2;
  if (tempC >= 19) return 3;
  if (tempC >= 14) return 4.5;
  if (tempC >= 8) return 5.5;
  return 7;
}

export function needsOuter(tempC, rain) {
  return (tempC != null && tempC < 15) || !!rain;
}

/** Every valid combination: top+bottom or dress, each optionally with one outer layer. */
export function combinations(items, { layers = true } = {}) {
  const by = (c) => items.filter((i) => i.category === c);
  const bases = [];
  for (const t of by("top")) for (const b of by("bottom")) bases.push([b, t]);
  for (const d of by("dress")) bases.push([d]);
  const outers = by("outer");
  const out = [];
  for (const base of bases) {
    out.push(base);
    if (layers) for (const o of outers) out.push([...base, o]);
  }
  return out;
}

export function pairHarmony(items) {
  let sum = 0, n = 0, worst = null;
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const h = harmony(items[i].color.rgb, items[j].color.rgb);
      sum += h.score; n++;
      if (!worst || h.score < worst.score) worst = { ...h, a: items[i], b: items[j] };
    }
  }
  return { score: n ? sum / n : 0.8, worst };
}

function daysSince(dateStr, today) {
  return Math.round((Date.parse(today) - Date.parse(dateStr)) / 864e5);
}

export function freshness(items, today) {
  const per = items.map((it) => {
    const last = (it.wears || []).slice().sort().pop();
    if (!last) return { item: it, value: 1, days: null };
    const d = daysSince(last, today);
    return { item: it, value: Math.min(1, Math.max(0, d) / 7), days: d };
  });
  return { score: per.reduce((s, p) => s + p.value, 0) / per.length, per };
}

/** Score one outfit in context. Returns parts (0..1) and plain-English reasons. */
export function scoreOutfit(items, ctx = {}) {
  const today = ctx.today || new Date().toISOString().slice(0, 10);
  const h = pairHarmony(items);
  const warmth = items.reduce((s, i) => s + (i.warmth || 2), 0);
  const target = warmthTarget(ctx.tempC);
  const weather = Math.max(0, 1 - Math.abs(warmth - target) * 0.22);
  const hasOuter = items.some((i) => i.category === "outer");
  const outerPenalty = needsOuter(ctx.tempC, ctx.rain) && !hasOuter ? 0.35 : 0;
  // A heavy knit or coat is wrong on a warm day even if the total "adds up".
  const heavy = ctx.tempC != null && ctx.tempC >= 22 ? items.find((i) => (i.warmth || 2) >= 3) : null;
  const formTarget = OCCASIONS[ctx.occasion] || 1;
  const formality = items.reduce((s, i) => s + (i.formality || 1), 0) / items.length;
  const occasion = Math.max(0, 1 - Math.abs(formality - formTarget) * 0.4);
  const fresh = freshness(items, today);

  const parts = {
    color: h.score,
    weather: Math.max(0, weather - outerPenalty - (heavy ? 0.5 : 0)),
    occasion,
    rotation: fresh.score,
  };
  const score = 0.4 * parts.color + 0.2 * parts.weather + 0.2 * parts.occasion + 0.2 * parts.rotation;

  const reasons = [];
  if (h.worst) {
    const w = h.worst;
    reasons.push(h.score >= GOOD
      ? `Colours work: ${w.reason} (${w.a.color.name} + ${w.b.color.name})`
      : `Colour risk: ${w.a.color.name} + ${w.b.color.name}, ${w.reason}`);
  }
  if (ctx.tempC != null) {
    if (heavy) reasons.push(`Too warm for the ${heavy.title.toLowerCase()} at ${Math.round(ctx.tempC)}°C`);
    else if (outerPenalty) reasons.push(`${Math.round(ctx.tempC)}°C${ctx.rain ? " and rain" : ""}: you'll want a layer`);
    else if (warmth < target - 1) reasons.push(`Might be cool for ${Math.round(ctx.tempC)}°C`);
    else if (warmth > target + 1) reasons.push(`Might be warm for ${Math.round(ctx.tempC)}°C`);
    else reasons.push(`Right weight for ${Math.round(ctx.tempC)}°C`);
  }
  const outer = items.find((x) => x.category === "outer");
  if (ctx.rain && outer) reasons.push(`Rain: the ${outer.title.toLowerCase()} goes on top`);
  const stale = fresh.per.filter((p) => p.days != null && p.days < 3);
  if (stale.length) reasons.push(`You wore the ${stale[0].item.title.toLowerCase()} ${stale[0].days === 0 ? "today" : stale[0].days + "d ago"}`);
  const never = fresh.per.filter((p) => p.days == null);
  if (never.length && never.length < items.length) reasons.push(`Gets your unworn ${never[0].item.title.toLowerCase()} out`);
  return { items, score, parts, reasons };
}

/**
 * A plain grade instead of a percentage. The weighted score only ranks outfits; shown as "87 %" it
 * looked more precise than a rule of thumb is. Each factor is good (>= 0.8), fair (>= 0.55) or weak,
 * and the grade follows from the factors: Great = all good, Good = nothing weak, OK = one weak,
 * Stretch = more than one.
 */
export const FACTOR_LABEL = { color: "Colours", weather: "Weather", occasion: "Occasion", rotation: "Not worn lately" };
export function gradeOutfit({ parts }) {
  const factors = Object.entries(parts).map(([key, v]) => ({ key, label: FACTOR_LABEL[key] || key, level: v >= 0.8 ? "good" : v >= 0.55 ? "fair" : "weak" }));
  const weak = factors.filter((f) => f.level === "weak").length;
  const grade = factors.every((f) => f.level === "good") ? "Great" : weak === 0 ? "Good" : weak === 1 ? "OK" : "Stretch";
  return { grade, factors };
}

/** Ranked, diverse outfit suggestions for today. */
export function planOutfits(closet, ctx = {}, limit = 6) {
  const scored = combinations(closet)
    .map((items) => scoreOutfit(items, ctx))
    .sort((a, b) => b.score - a.score);
  const picked = [];
  for (const o of scored) {
    // Keep suggestions varied: at most one shared piece with anything already picked.
    const ok = picked.every((p) => p.items.filter((i) => o.items.includes(i)).length <= 1);
    if (ok) picked.push(o);
    if (picked.length >= limit) break;
  }
  // Show them in grade order (score breaks ties), so an "OK" never sits above a "Good".
  const rank = { Great: 0, Good: 1, OK: 2, Stretch: 3 };
  return picked
    .map((o) => ({ o, r: rank[gradeOutfit(o).grade] }))
    .sort((a, b) => a.r - b.r || b.o.score - a.o.score)
    .map((x) => x.o);
}

/**
 * Context-free "does this combination work", used for buy/skip counting: colours must agree
 * and the pieces must not be more than one step apart in formality (no dressy blazer over a gym tee).
 */
export function works(items) {
  const f = items.map((i) => i.formality || 1);
  return pairHarmony(items).score >= GOOD && Math.max(...f) - Math.min(...f) <= 1;
}

/**
 * Outfits a closet can make, counted the way people think about them: a top + bottom or a dress.
 * Layers are counted only when the piece being judged is a layer (how many outfits can it go
 * over?) or a dress (whose versatility comes from what you can wear over it).
 */
function countable(items, focus) {
  return combinations(items, { layers: focus?.category === "outer" || focus?.category === "dress" });
}

/**
 * Should I buy this? Counts the outfits a candidate piece adds to the closet,
 * finds near-duplicates the user already owns, and picks the best look to try on.
 */
// Kind within a category. Two tops of the same colour are only interchangeable when they are the same
// kind of top: a white blouse and a white tee do different jobs.
export const KINDS = {
  top: { tee: "T-shirt or tank", shirt: "Shirt or blouse", knit: "Knit or sweater" },
  bottom: { trousers: "Trousers or jeans", skirt: "Skirt" },
  outer: { jacket: "Jacket", coat: "Coat", blazer: "Blazer" },
  dress: { dress: "Dress" },
};
export function kindOf(item) {
  const options = KINDS[item.category] || {};
  if (item.kind && item.kind in options) return item.kind;
  const t = (item.title || "").toLowerCase();
  if (item.category === "top") {
    if (/t-?shirt|\btee\b|tank|cami/.test(t)) return "tee";
    if (/sweater|knit|jumper|cardigan|turtleneck|hoodie|sweatshirt/.test(t)) return "knit";
    if (/shirt|blouse/.test(t)) return "shirt";
    return "tee";
  }
  if (item.category === "bottom") return /skirt/.test(t) ? "skirt" : "trousers";
  if (item.category === "outer") return /coat|trench|parka/.test(t) ? "coat" : /blazer/.test(t) ? "blazer" : "jacket";
  return "dress";
}
const KIND_NOUN = { tee: "T-shirt", shirt: "shirt", knit: "knit", trousers: "pair of trousers", skirt: "skirt", jacket: "jacket", coat: "coat", blazer: "blazer", dress: "dress" };

export function analyzeCandidate(closet, candidate, { price } = {}) {
  const withIt = countable([...closet, candidate], candidate).filter((c) => c.includes(candidate));
  const good = withIt.filter(works);
  const baseCount = combinations(closet, { layers: false }).filter(works).length;

  const candLab = srgbToLab(candidate.color.rgb);
  // Near-duplicates: same kind (tee vs tee, not tee vs blouse), dress level at most one step apart,
  // and a similar colour.
  const candKind = kindOf(candidate);
  const duplicates = closet
    .filter((i) => i.category === candidate.category && kindOf(i) === candKind && Math.abs((i.formality || 1) - (candidate.formality || 1)) <= 1)
    .map((i) => ({ item: i, dE: deltaE(candLab, srgbToLab(i.color.rgb)) }))
    .filter((d) => d.dE < 16)
    .sort((a, b) => a.dE - b.dE);

  const partners = new Map();
  for (const combo of good) for (const i of combo) if (i !== candidate) partners.set(i.id, i);

  const bestNew = good
    .map((items) => scoreOutfit(items, { occasion: formalityName(candidate.formality) }))
    .sort((a, b) => b.score - a.score)[0] || null;

  const unlocked = good.length;
  // The bar: a new piece should earn its place at least as well as a typical piece of the same
  // type you already own (median number of outfits each of them is part of). That scales with
  // the closet - 3 outfits is a lot in a 6-piece closet and very little in a 40-piece one.
  const typical = typicalOutfitsPerPiece(closet, candidate.category);
  const kind = { top: "top", bottom: "bottom", dress: "dress", outer: "layer" }[candidate.category] || "piece";
  const noun = (n) => (candidate.category === "outer" ? `outfit${n === 1 ? "" : "s"} it layers over` : `new outfit${n === 1 ? "" : "s"}`);
  let verdict, tone;
  if (duplicates.length && duplicates[0].dE < 10) {
    verdict = `You already own a ${KIND_NOUN[candKind]} like this in almost the same colour: ${duplicates[0].item.title.toLowerCase()}. It adds outfits on paper, but mostly the ones you can already make.`;
    tone = "skip";
  } else if (unlocked === 0) {
    verdict = "Nothing in your closet pairs well with it yet.";
    tone = "skip";
  } else if (typical.n && unlocked < typical.median) {
    verdict = `${unlocked} ${noun(unlocked)} - fewer than a typical ${kind} you own (${typical.median}). Think twice.`;
    tone = "maybe";
  } else {
    verdict = typical.n
      ? `${unlocked} ${noun(unlocked)} - at least as many as a typical ${kind} you own (${typical.median}).`
      : `${unlocked} ${noun(unlocked)} with what you own.`;
    tone = "buy";
  }
  const p = price ?? candidate.price;
  return {
    unlocked,
    baseCount,
    growth: baseCount ? unlocked / baseCount : null,
    partners: [...partners.values()],
    duplicates,
    bestNew,
    costPerOutfit: p && unlocked ? p / unlocked : null,
    typical,
    verdict,
    tone,
  };
}

/**
 * Median number of good outfits each owned piece of this category is part of (all pieces if
 * fewer than two of that category). The yardstick for "is this new piece pulling its weight?".
 */
export function typicalOutfitsPerPiece(closet, category) {
  const same = closet.filter((i) => i.category === category);
  const pool = same.length >= 2 ? same : closet;
  const counts = pool.map((it) => countable(closet, it).filter((c) => c.includes(it)).filter(works).length).sort((a, b) => a - b);
  if (!counts.length) return { median: 0, n: 0, sameCategory: false };
  const m = counts.length >> 1;
  const median = counts.length % 2 ? counts[m] : Math.round((counts[m - 1] + counts[m]) / 2);
  return { median, n: counts.length, sameCategory: pool === same };
}

/**
 * What single piece would unlock the most new outfits? Tries a neutral piece of each
 * category in each neutral colour and reports the best few.
 */
export function findGaps(closet, limit = 3) {
  const neutrals = PALETTE.filter((p) => p.neutral);
  const base = combinations(closet, { layers: false }).filter(works).length;
  const ideas = [];
  for (const category of ["top", "bottom", "outer"]) {
    for (const c of neutrals) {
      const probe = {
        id: `probe-${category}-${c.name}`, title: `${c.name} ${category}`, category,
        color: { rgb: c.rgb, name: c.name, neutral: true }, warmth: 2, formality: 2,
      };
      const lab = srgbToLab(c.rgb);
      const dup = closet.some((i) => i.category === category && deltaE(lab, srgbToLab(i.color.rgb)) < 16);
      if (dup) continue;
      const added = countable([...closet, probe], probe).filter((x) => x.includes(probe)).filter(works).length;
      ideas.push({ category, color: c.name, rgb: c.rgb, added });
    }
  }
  ideas.sort((a, b) => b.added - a.added);
  const seen = new Set();
  return {
    base,
    ideas: ideas.filter((i) => (seen.has(i.category) ? false : seen.add(i.category))).slice(0, limit),
  };
}

export function formalityName(f) {
  return f >= 3 ? "evening" : f >= 2 ? "work" : "casual";
}

/**
 * The order garments are layered onto the person for a chained try-on:
 * bottoms first, then the top (so it sits over the waistband), outerwear last.
 */
export function layerOrder(items) {
  const rank = { bottom: 0, dress: 0, top: 1, outer: 2 };
  return [...items].sort((a, b) => rank[a.category] - rank[b.category]);
}

/**
 * Placement check: did the garment land where it belongs? A top or jacket should change the
 * torso more than the legs; trousers and skirts the other way round. Measured on the actual
 * before/after images (see bodyBandChange). Catches the occasional result where the engine
 * reads a top as a skirt.
 */
const MARGIN = 1.5;
export function placementVerdict(category, { upper, lower }) {
  if (Math.max(upper, lower) < 2) return { ok: false, why: "The garment doesn't seem to have changed the photo." };
  // Flag only a clear miss (1.5x): a white tee over a white tee, or black trousers over black leggings,
  // changes both bands a little and must not be flagged (measured: tools/placement-check-data.md).
  if (category === "top" && lower > MARGIN * upper) return { ok: false, why: "This top seems to have landed on the lower body." };
  if (category === "outer" && upper < 3) return { ok: false, why: "The jacket doesn't seem to show on the upper body." };
  if (category === "bottom" && upper > MARGIN * lower) return { ok: false, why: "These seem to have changed the upper body instead of the legs." };
  return { ok: true };
}
