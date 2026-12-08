// Chained try-on: dress the person one garment at a time.
//   photo --(jeans)--> look 1 --(shirt)--> look 2 --(coat)--> look 3
// Each step's result becomes the next step's person image, so one outfit is built from
// several single-garment try-ons. Every step is cached by (person, garments so far), so
// "jeans + white tee" and "jeans + navy knit" share the paid jeans step.

import { db } from "./db.js";
import { api, withRetry, pollTryOn, ApiError } from "./api.js";
import { layerOrder, placementVerdict } from "./planner.js";
import { bodyBandChange, colorCheck } from "./image.js";

const DAY = 864e5;
const fresh = (iso, margin = 30 * 60e3) => iso && Date.parse(iso) - margin > Date.now();

async function shortHash(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Uploaded ids live 24 h. Reuse one while it's valid, otherwise upload again (uploads are free). */
async function uploadedRef(record, store) {
  if (record.clothsyId && fresh(record.clothsyExpires)) return { imageId: record.clothsyId };
  const up = await withRetry(() => api.upload(record.blob));
  record.clothsyId = up.id;
  record.clothsyExpires = up.expiresAt || new Date(Date.now() + DAY).toISOString();
  if (store) await db.put(store, record);
  return { imageId: up.id };
}

/** An item's part of a cache key. A replaced photo gets a new rev, so old results aren't reused. */
export const stepRef = (x) => (x.rev ? `${x.id}~${x.rev}` : x.id);

/**
 * Remember that the engine put this piece in the wrong place. Measured on our three misplacements:
 * retrying the same photo never fixed it (0 of 9 retries with a clearer title, a padded photo,
 * a different layer order or another model; tools/retry-data.md), so the app asks for a different
 * photo instead of offering paid retries.
 */
async function markMiss(item, cacheKey) {
  item.engineMiss = { at: new Date().toISOString(), step: cacheKey };
  if (!item.candidate) await db.put("items", item);
}

let sampleIndex;
async function sampleLooks() {
  sampleIndex ||= fetch("/samples/looks.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return sampleIndex;
}

/**
 * @param person  { key, blob, clothsyId?, clothsyExpires?, store? }  store = "kv" record to persist ids
 * @param items   closet items (with .blob)
 * @param onStep  (event) => void   progress for the UI
 */
export async function runChain({ person, items, onStep = () => {}, signal }) {
  const order = layerOrder(items);
  const steps = [];
  let prev = null;

  // Latency: upload every photo a live step will need in parallel, up front (uploads are free),
  // instead of one by one between try-ons.
  const samples0 = await sampleLooks();
  const live = [];
  for (let i = 0; i < order.length; i++) {
    const k = `${person.key}|${order.slice(0, i + 1).map(stepRef).join("+")}`;
    if (!(await db.get("steps", k))?.blob && !(samples0[k] && !(await db.getKV(`skipSample:${k}`, false)))) live.push(i);
  }
  if (live.length) {
    onStep({ index: live[0], total: order.length, item: order[live[0]], state: "uploading" });
    await Promise.all([
      ...(live[0] === 0 ? [uploadedRef(person, person.store)] : []),
      ...live.map((i) => uploadedRef(order[i], order[i].candidate ? null : "items")),
    ]);
  }
  for (let i = 0; i < order.length; i++) {
    const item = order[i];
    const cacheKey = `${person.key}|${order.slice(0, i + 1).map(stepRef).join("+")}`;
    onStep({ index: i, total: order.length, item, state: "checking" });

    // 1) Already made on this device?
    let step = await db.get("steps", cacheKey);
    if (step?.blob && step.placement && !step.placement.ok && !step.placement.accepted) {
      onStep({ index: i, total: order.length, item, state: "suspect", step });
      throw placementError(step, cacheKey);
    }
    if (step?.blob) {
      await checkColour(step, prev ? prev.blob : person.blob, item);
      steps.push(step);
      onStep({ index: i, total: order.length, item, state: "cached", step });
      prev = step;
      continue;
    }

    // 2) Pre-made sample look (sample model + sample closet), served from this site.
    const samples = await sampleLooks();
    if (samples[cacheKey] && !(await db.getKV(`skipSample:${cacheKey}`, false))) {
      const url = new URL(samples[cacheKey].file, location.origin).toString();
      const blob = await fetch(url).then((r) => r.blob());
      // Some pre-made results are real misplacements, kept so the placement check can be seen without spending a credit.
      const placement = samples[cacheKey].placement || { ok: true };
      step = { id: cacheKey, blob, resultUrl: url, urlExpires: "9999-12-31T00:00:00Z", ms: samples[cacheKey].ms ?? null, at: new Date().toISOString(), sample: true, placement };
      await db.put("steps", step);
      if (!placement.ok) {
        await markMiss(item, cacheKey);
        onStep({ index: i, total: order.length, item, state: "suspect", step });
        throw placementError(step, cacheKey);
      }
      await checkColour(step, prev ? prev.blob : person.blob, item);
      steps.push(step);
      onStep({ index: i, total: order.length, item, state: "cached", step });
      prev = step;
      continue;
    }

    // 3) Live try-on.
    onStep({ index: i, total: order.length, item, state: "uploading" });
    let personRef;
    if (!prev) personRef = await uploadedRef(person, person.store);
    else if (fresh(prev.urlExpires) && /^https:/.test(prev.resultUrl)) personRef = { url: prev.resultUrl };
    else personRef = await uploadedRef(prev, "steps");
    const garmentRef = await uploadedRef(item, item.candidate ? null : "items");

    const attemptKey = `attempt:${cacheKey}`;
    const attempt = (await db.getKV(attemptKey, 0)) || 0;
    const idempotencyKey = `cm-${await shortHash(cacheKey)}-${attempt}`;
    const body = {
      person: personRef, garment: garmentRef, title: item.title, idempotencyKey,
      consent: person.consent === true,
      consentRecord: { at: person.consentAt, photo: person.key },
    };

    const t0 = performance.now();
    let started;
    try {
      started = await withRetry(() => api.start(body), {
        onWait: (ms) => onStep({ index: i, total: order.length, item, state: "waiting", ms }),
      });
    } catch (e) {
      // Our own result URL couldn't be fetched by Clothsy: fall back to uploading the bytes.
      if (e.code === "IMAGE_DOWNLOAD_FAILED" && personRef.url && prev) {
        body.person = await uploadedRef(prev, "steps");
        started = await withRetry(() => api.start(body));
      } else throw e;
    }
    onStep({ index: i, total: order.length, item, state: "running", ms: 0 });
    const done = await pollTryOn(started.id, {
      signal,
      onTick: (r, ms) => onStep({ index: i, total: order.length, item, state: "running", ms }),
    });
    const ms = Math.round(performance.now() - t0);
    if (done.status !== "success") {
      await db.setKV(attemptKey, attempt + 1); // next click gets a fresh idempotency key
      throw new ApiError(done.message || "That try-on did not finish. No credit was used.", 200, "TRYON_FAILED");
    }
    // Keep the exact bytes (the file carries Clothsy's machine-readable AI label).
    const blob = await api.resultBlob(done.resultUrl);
    // Placement check: compare the photo before and after this garment.
    const change = await bodyBandChange(prev ? prev.blob : person.blob, blob).catch(() => null);
    const placement = change ? placementVerdict(item.category, change) : { ok: true };
    step = { id: cacheKey, blob, resultUrl: done.resultUrl, urlExpires: new Date(Date.now() + DAY).toISOString(), ms, tryonId: done.id, at: new Date().toISOString(), change, placement };
    await db.put("steps", step);
    if (!placement.ok) {
      await markMiss(item, cacheKey);
      onStep({ index: i, total: order.length, item, state: "suspect", step });
      throw placementError(step, cacheKey);
    }
    await checkColour(step, prev ? prev.blob : person.blob, item);
    steps.push(step);
    onStep({ index: i, total: order.length, item, state: "done", step });
    prev = step;
  }
  return { order, steps, final: steps[steps.length - 1] };
}

/**
 * Colour check for a finished step: compares the garment as worn with the colour read from the
 * garment photo (the image the engine saw), not with the name the user gave it. Never blocks.
 */
async function checkColour(step, beforeBlob, item) {
  const rgb = item.photoRgb || item.color?.rgb;
  if (!rgb || step.color) return step;
  step.color = await colorCheck(beforeBlob, step.blob, item.category, rgb).catch(() => ({ known: false }));
  step.color.garment = rgb;
  await db.put("steps", step);
  return step;
}

function placementError(step, cacheKey) {
  const e = new ApiError(step.placement.why, 200, "PLACEMENT");
  e.step = step;
  e.cacheKey = cacheKey;
  return e;
}

/** Throw away a step that failed the placement check; the next run uses a fresh idempotency key. */
export async function retryStep(cacheKey) {
  const attemptKey = `attempt:${cacheKey}`;
  await db.setKV(attemptKey, ((await db.getKV(attemptKey, 0)) || 0) + 1);
  await db.setKV(`skipSample:${cacheKey}`, true); // a retried pre-made step runs live
  await db.del("steps", cacheKey);
}

/** The user looked at a flagged step and is happy with it. */
export async function acceptStep(cacheKey, item) {
  const s = await db.get("steps", cacheKey);
  if (s) { s.placement = { ...s.placement, accepted: true }; await db.put("steps", s); }
  if (item?.engineMiss) { delete item.engineMiss; if (!item.candidate) await db.put("items", item); }
}

/** How many paid try-ons an outfit would need right now (cached / sample steps are free). */
export async function costOf(person, items) {
  const order = layerOrder(items);
  const samples = await sampleLooks();
  let n = 0;
  for (let i = 0; i < order.length; i++) {
    const key = `${person.key}|${order.slice(0, i + 1).map(stepRef).join("+")}`;
    const s = await db.get("steps", key);
    if (!s?.blob && !(samples[key] && !(await db.getKV(`skipSample:${key}`, false)))) n++;
  }
  return n;
}
