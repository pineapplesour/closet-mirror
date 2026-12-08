// Placement check maths (pure, no DOM): did a garment change the part of the body it belongs on?
//
// Input: two small greyscale copies (w x h, row-major) of the photo before and after one try-on step.
// 1) Find the person: pixels that differ clearly from the background colour (median of the image
//    border) in the "before" photo. Their bounding box gives head-to-feet in this photo, so the
//    check works whether the person fills the frame or stands small in a wide shot.
// 2) Measure the mean change inside two bands of that box, as fractions of the person's height:
//    torso 18-50 % (below the head, above the hips) and legs 52-92 % (hips to ankles).
// If no clear person box is found (busy background), fall back to the whole frame.

export const BANDS = { upper: [0.18, 0.5], lower: [0.52, 0.92] };

export function borderMedian(g, w, h) {
  const v = [];
  for (let x = 0; x < w; x++) v.push(g[x], g[(h - 1) * w + x]);
  for (let y = 1; y < h - 1; y++) v.push(g[y * w], g[y * w + w - 1]);
  v.sort((a, b) => a - b);
  return v[v.length >> 1];
}

/** Bounding box of pixels that stand out from the background, or null if none looks like a person. */
export function personBox(g, w, h, thresh = 28) {
  const bg = borderMedian(g, w, h);
  const rowHits = new Array(h).fill(0), colHits = new Array(w).fill(0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (Math.abs(g[y * w + x] - bg) > thresh) { rowHits[y]++; colHits[x]++; }
  }
  // A row/column belongs to the person if at least 2 pixels in it stand out (ignores specks).
  const rows = rowHits.map((n, y) => (n >= 2 ? y : -1)).filter((y) => y >= 0);
  const cols = colHits.map((n, x) => (n >= 2 ? x : -1)).filter((x) => x >= 0);
  if (!rows.length || !cols.length) return null;
  const box = { x0: cols[0], x1: cols[cols.length - 1] + 1, y0: rows[0], y1: rows[rows.length - 1] + 1 };
  const tall = (box.y1 - box.y0) / h, wide = (box.x1 - box.x0) / w;
  // Background clutter makes the "person" fill the whole frame; a person is taller than wide.
  if (tall < 0.35 || (wide > 0.95 && tall > 0.95)) return null;
  return box;
}

/** Mean absolute change in the torso and leg bands of the person's box. */
export function bandChange(before, after, w, h) {
  const box = personBox(before, w, h) || { x0: 0, x1: w, y0: 0, y1: h };
  const H = box.y1 - box.y0;
  const band = ([f0, f1]) => {
    const y0 = Math.max(0, Math.floor(box.y0 + f0 * H)), y1 = Math.min(h, Math.ceil(box.y0 + f1 * H));
    let s = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = box.x0; x < box.x1; x++) { s += Math.abs(before[y * w + x] - after[y * w + x]); n++; }
    return n ? s / n : 0;
  };
  return { upper: band(BANDS.upper), lower: band(BANDS.lower), box };
}
