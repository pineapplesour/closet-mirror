// Colour science for garments: find a garment's main colour in its photo, name it,
// and judge whether two colours work together. Pure functions, no DOM, so it can be unit tested.

export function srgbToLab([r, g, b]) {
  const lin = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function deltaE(lab1, lab2) {
  return Math.hypot(lab1[0] - lab2[0], lab1[1] - lab2[1], lab1[2] - lab2[2]);
}

/** Lightness, chroma and hue angle (degrees) of an sRGB colour. */
export function lch(rgb) {
  const [L, a, b] = srgbToLab(rgb);
  const C = Math.hypot(a, b);
  let H = (Math.atan2(b, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H };
}

export function hex(rgb) {
  return "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}
export function fromHex(h) {
  const m = h.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16));
}

// Named garment colours. "neutral" colours go with almost anything.
export const PALETTE = [
  { name: "black", rgb: [24, 24, 26], neutral: true },
  { name: "charcoal", rgb: [64, 66, 70], neutral: true },
  { name: "grey", rgb: [140, 142, 146], neutral: true },
  { name: "light grey", rgb: [200, 201, 204], neutral: true },
  { name: "white", rgb: [244, 244, 240], neutral: true },
  { name: "cream", rgb: [236, 226, 204], neutral: true },
  { name: "beige", rgb: [210, 190, 160], neutral: true },
  { name: "camel", rgb: [190, 145, 95], neutral: true },
  { name: "brown", rgb: [110, 75, 50], neutral: true },
  { name: "khaki", rgb: [170, 160, 120], neutral: true },
  { name: "navy", rgb: [30, 40, 75], neutral: true },
  { name: "denim", rgb: [75, 100, 140], neutral: true },
  { name: "light denim", rgb: [140, 165, 195], neutral: true },
  { name: "olive", rgb: [95, 100, 55], neutral: true },
  { name: "sky blue", rgb: [150, 190, 230], neutral: false },
  { name: "cobalt", rgb: [40, 80, 180], neutral: false },
  { name: "teal", rgb: [30, 120, 120], neutral: false },
  { name: "forest green", rgb: [40, 85, 55], neutral: false },
  { name: "sage", rgb: [160, 175, 145], neutral: false },
  { name: "mustard", rgb: [205, 160, 40], neutral: false },
  { name: "orange", rgb: [225, 110, 40], neutral: false },
  { name: "red", rgb: [190, 35, 40], neutral: false },
  { name: "burgundy", rgb: [110, 30, 45], neutral: false },
  { name: "pink", rgb: [235, 165, 180], neutral: false },
  { name: "lavender", rgb: [180, 165, 210], neutral: false },
  { name: "purple", rgb: [95, 55, 125], neutral: false },
];
const PALETTE_LAB = PALETTE.map((p) => ({ ...p, lab: srgbToLab(p.rgb) }));

export function nameColor(rgb) {
  const lab = srgbToLab(rgb);
  let best = PALETTE_LAB[0], bestD = Infinity;
  for (const p of PALETTE_LAB) {
    const d = deltaE(lab, p.lab);
    if (d < bestD) { bestD = d; best = p; }
  }
  // Very low chroma reads as a neutral even if the nearest name is a hue.
  const { C } = lch(rgb);
  return { name: best.name, neutral: best.neutral || C < 12 };
}

/**
 * Dominant garment colour from raw RGBA pixels (e.g. a 64x64 canvas).
 * The background is estimated from the border pixels and masked out,
 * then a small k-means in Lab space picks the largest remaining cluster.
 */
export function dominantColor(data, width, height, k = 3) {
  const px = (x, y) => {
    const i = (y * width + x) * 4;
    return [data[i], data[i + 1], data[i + 2], data[i + 3]];
  };
  const border = [];
  for (let x = 0; x < width; x++) { border.push(px(x, 0), px(x, height - 1)); }
  for (let y = 0; y < height; y++) { border.push(px(0, y), px(width - 1, y)); }
  const opaqueBorder = border.filter((p) => p[3] > 200);
  const bgLab = opaqueBorder.length
    ? srgbToLab(median3(opaqueBorder))
    : null;

  const samples = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = px(x, y);
      if (p[3] < 200) continue; // transparent PNG background
      const lab = srgbToLab(p);
      if (bgLab && deltaE(lab, bgLab) < 14) continue;
      samples.push({ rgb: p.slice(0, 3), lab });
    }
  }
  if (samples.length < 20) {
    // Garment colour equals the background (e.g. white shirt on white): fall back to the centre.
    const c = px(width >> 1, height >> 1).slice(0, 3);
    return { rgb: c, share: 0 };
  }
  // k-means++-ish deterministic init: spread seeds along sorted lightness.
  const sorted = [...samples].sort((a, b) => a.lab[0] - b.lab[0]);
  let centers = Array.from({ length: k }, (_, i) => sorted[Math.floor(((i + 0.5) / k) * sorted.length)].lab.slice());
  let assign = new Array(samples.length).fill(0);
  for (let iter = 0; iter < 8; iter++) {
    for (let i = 0; i < samples.length; i++) {
      let bi = 0, bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = deltaE(samples[i].lab, centers[c]);
        if (d < bd) { bd = d; bi = c; }
      }
      assign[i] = bi;
    }
    centers = centers.map((old, c) => {
      const mem = samples.filter((_, i) => assign[i] === c);
      if (!mem.length) return old;
      return [0, 1, 2].map((j) => mem.reduce((s, m) => s + m.lab[j], 0) / mem.length);
    });
  }
  const counts = centers.map((_, c) => assign.filter((a) => a === c).length);
  const top = counts.indexOf(Math.max(...counts));
  const members = samples.filter((_, i) => assign[i] === top);
  const rgb = [0, 1, 2].map((j) => members.reduce((s, m) => s + m.rgb[j], 0) / members.length);
  return { rgb: rgb.map(Math.round), share: counts[top] / samples.length };
}

function median3(pixels) {
  return [0, 1, 2].map((j) => {
    const v = pixels.map((p) => p[j]).sort((a, b) => a - b);
    return v[v.length >> 1];
  });
}

/**
 * How well two garment colours work together, 0..1, with a short human reason.
 * Rules of thumb stylists use: neutrals anchor, analogous hues are calm,
 * complementary hues are bold, and some lightness contrast between pieces reads as intentional.
 */
export function harmony(rgbA, rgbB) {
  const a = lch(rgbA), b = lch(rgbB);
  const na = nameColor(rgbA).neutral, nb = nameColor(rgbB).neutral;
  const contrast = Math.abs(a.L - b.L);
  const contrastBonus = contrast > 35 ? 0.08 : contrast > 18 ? 0.04 : contrast < 8 ? -0.06 : 0;
  let score, reason;
  if (na && nb) {
    score = 0.82; reason = "two neutrals";
  } else if (na || nb) {
    score = 0.9; reason = "a neutral anchors the colour";
  } else {
    let dh = Math.abs(a.H - b.H);
    if (dh > 180) dh = 360 - dh;
    if (dh < 30) { score = 0.84; reason = "analogous colours"; }
    else if (dh > 150) { score = 0.74; reason = "complementary colours, bold"; }
    else if (dh > 100 && dh < 140) { score = 0.58; reason = "triadic colours, playful"; }
    else { score = 0.36; reason = "these colours compete"; }
  }
  return { score: clamp(score + contrastBonus, 0, 1), reason, contrast: Math.round(contrast) };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
