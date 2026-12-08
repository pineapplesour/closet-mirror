import test from "node:test";
import assert from "node:assert/strict";
import { wornColor, colorVerdict, wornDelta, labToRgb } from "../src/lib/colorcheck.js";
import { srgbToLab } from "../src/lib/color.js";

const W = 48, H = 64;
// Plain light background, a "person" in skin tone standing in rows 4..60, columns 18..30.
function photo() {
  const p = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) p.set([235, 232, 225], i * 3);
  for (let y = 4; y < 60; y++) for (let x = 18; x < 30; x++) p.set([200, 160, 130], (y * W + x) * 3);
  return p;
}
// Paint a garment colour over rows [y0, y1) of the person.
function wear(p, y0, y1, rgb) {
  const out = p.slice();
  for (let y = y0; y < y1; y++) for (let x = 18; x < 30; x++) out.set(rgb, (y * W + x) * 3);
  return out;
}

test("Lab to sRGB round trip", () => {
  for (const c of [[24, 24, 26], [40, 80, 180], [210, 190, 160], [244, 244, 240]]) {
    assert.deepEqual(labToRgb(srgbToLab(c)).map((v, i) => Math.abs(v - c[i]) <= 1), [true, true, true]);
  }
});

test("a top that kept its colour passes", () => {
  const before = photo(), after = wear(before, 15, 32, [40, 80, 180]);
  const v = colorVerdict([40, 80, 180], wornColor(before, after, W, H, "top"));
  assert.equal(v.known, true);
  assert.equal(v.ok, true);
});

test("a top that came out in another colour is flagged", () => {
  const before = photo(), after = wear(before, 15, 32, [190, 35, 40]); // cobalt photo, red result
  const v = colorVerdict([40, 80, 180], wornColor(before, after, W, H, "top"));
  assert.equal(v.ok, false);
  assert.ok(v.delta > 15);
});

test("newly shown skin is not mistaken for the garment colour", () => {
  // Before: trousers to the ankle. After: a short denim skirt, so knees and shins (skin) also changed.
  const before = wear(photo(), 33, 58, [20, 20, 22]);
  const after = wear(wear(before, 33, 58, [200, 160, 130]), 33, 46, [60, 85, 110]);
  const v = colorVerdict([60, 85, 110], wornColor(before, after, W, H, "bottom"));
  assert.equal(v.ok, true);
});

test("too little change to tell gives no verdict", () => {
  const before = wear(photo(), 15, 32, [244, 244, 240]);
  const after = wear(before, 15, 32, [240, 240, 236]); // white tee over a white tee
  assert.equal(colorVerdict([244, 244, 240], wornColor(before, after, W, H, "top")).known, false);
});

test("lightness counts half: a shaded navy is still navy, navy vs cobalt is not", () => {
  const navy = srgbToLab([30, 40, 75]);
  assert.ok(wornDelta(navy, srgbToLab([20, 27, 55])) < 15);
  assert.ok(wornDelta(navy, srgbToLab([40, 80, 180])) > 15);
});
