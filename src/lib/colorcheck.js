// Colour check (pure, no DOM): did the try-on keep the garment's colour?
//
// Input: small RGB copies (w x h, 3 values per pixel, row-major) of the photo before and after one
// try-on step, the garment's category and its colour (sRGB) as read from the garment photo.
// 1) Find the person's box in the "before" photo (same as the placement check).
// 2) Inside the band where the garment belongs (torso for tops and jackets, legs for bottoms,
//    both for dresses), keep only the pixels that changed clearly between before and after.
//    Those are the garment as the engine drew it; skin, hair and background mostly stay put.
// 3) Those pixels are grouped into three colour clusters (small k-means in Lab).
// 4) The cluster (covering at least a quarter of the change) closest to the garment colour is compared
//    with it. Lightness counts half (a worn garment has folds and
//    shadows that a flat product shot doesn't), hue and chroma count fully.
// Not a blocker: a different colour is shown as a badge so the user can judge the photo.

import { srgbToLab } from "./color.js";
import { personBox } from "./placement.js";

export const COLOR_BANDS = {
  top: [0.2, 0.48],
  outer: [0.2, 0.48],
  bottom: [0.56, 0.9],
  dress: [0.22, 0.7],
};

/** Colour difference with lightness weighted 0.5 (worn fabric is shaded; hue shifts matter more). */
export function wornDelta(labA, labB, lWeight = 0.5) {
  return Math.hypot(lWeight * (labA[0] - labB[0]), labA[1] - labB[1], labA[2] - labB[2]);
}

function grey(rgb, n) {
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
  return g;
}

/**
 * k-means (Lab) of the changed pixels. Returns every cluster with its share, largest first.
 */
function clusters(labs, k = 3) {
  const sorted = [...labs].sort((a, b) => a[0] - b[0]);
  let centers = Array.from({ length: k }, (_, i) => sorted[Math.floor(((i + 0.5) / k) * sorted.length)].slice());
  const assign = new Array(labs.length).fill(0);
  for (let iter = 0; iter < 10; iter++) {
    for (let i = 0; i < labs.length; i++) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = Math.hypot(labs[i][0] - centers[c][0], labs[i][1] - centers[c][1], labs[i][2] - centers[c][2]);
        if (d < bd) { bd = d; bi = c; }
      }
      assign[i] = bi;
    }
    centers = centers.map((old, c) => {
      const mem = labs.filter((_, i) => assign[i] === c);
      return mem.length ? [0, 1, 2].map((j) => mem.reduce((s, m) => s + m[j], 0) / mem.length) : old;
    });
  }
  return centers
    .map((lab, c) => ({ lab, share: assign.filter((a) => a === c).length / labs.length }))
    .filter((c) => c.share > 0)
    .sort((a, b) => b.share - a.share);
}

/**
 * Worn colour of the garment just added, in Lab, or null when too little of the photo changed to tell
 * (e.g. a white tee over a white tee).
 */
export function wornColor(before, after, w, h, category, { changeMin = 18, minPixels = 12 } = {}) {
  const n = w * h;
  const box = personBox(grey(before, n), w, h) || { x0: 0, x1: w, y0: 0, y1: h };
  const [f0, f1] = COLOR_BANDS[category] || COLOR_BANDS.top;
  const H = box.y1 - box.y0;
  const y0 = Math.max(0, Math.floor(box.y0 + f0 * H)), y1 = Math.min(h, Math.ceil(box.y0 + f1 * H));
  const labs = [];
  let total = 0;
  for (let y = y0; y < y1; y++) for (let x = box.x0; x < box.x1; x++) {
    const i = (y * w + x) * 3;
    total++;
    const b = srgbToLab([before[i], before[i + 1], before[i + 2]]);
    const a = srgbToLab([after[i], after[i + 1], after[i + 2]]);
    if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > changeMin) labs.push(a);
  }
  if (labs.length < minPixels) return null;
  return { clusters: clusters(labs), changed: labs.length / Math.max(1, total) };
}

export const COLOR_LIMIT = 15; // wornDelta above this = "colour came out different" (measured: tools/color-check-data.md)

export const MIN_SHARE = 0.25; // a colour must cover at least a quarter of the changed area to count

/**
 * Is the garment's colour one of the main colours of what changed? Newly shown skin (a shorter skirt)
 * or a shadow can be the biggest cluster, so every cluster covering at least MIN_SHARE is a candidate
 * and the closest one is compared. If the engine recoloured the garment, none of them is close.
 */
export function colorVerdict(garmentRgb, worn, limit = COLOR_LIMIT) {
  if (!worn) return { known: false };
  const g = srgbToLab(garmentRgb);
  const main = worn.clusters.filter((c) => c.share >= MIN_SHARE);
  const best = main.map((c) => ({ ...c, d: wornDelta(g, c.lab) })).sort((a, b) => a.d - b.d)[0];
  return { known: true, delta: Math.round(best.d * 10) / 10, ok: best.d <= limit, worn: labToRgb(best.lab), share: best.share };
}

/** Lab (D65) back to sRGB 0..255, for showing the worn colour as a swatch. */
export function labToRgb([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
  const X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883;
  const R = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  const G = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  const B = 0.0557 * X - 0.204 * Y + 1.057 * Z;
  const g = (c) => Math.round(255 * Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
  return [g(R), g(G), g(B)];
}
