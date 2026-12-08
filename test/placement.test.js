import test from "node:test";
import assert from "node:assert/strict";
import { personBox, bandChange } from "../src/lib/placement.js";
import { placementVerdict } from "../src/lib/planner.js";

const W = 48, H = 64;
// A plain background (200) with a "person" (80) standing in rows y0..y1, columns 18..30.
function photo(y0, y1) {
  const g = new Float32Array(W * H).fill(200);
  for (let y = y0; y < y1; y++) for (let x = 18; x < 30; x++) g[y * W + x] = 80;
  return g;
}
// Paint the garment over a fraction [f0, f1) of the person's height.
function dress(g, y0, y1, f0, f1) {
  const out = g.slice(), h = y1 - y0;
  for (let y = Math.floor(y0 + f0 * h); y < y0 + f1 * h; y++) for (let x = 18; x < 30; x++) out[y * W + x] = 140;
  return out;
}

test("finds the person's box on a plain background", () => {
  assert.deepEqual(personBox(photo(4, 62), W, H), { x0: 18, x1: 30, y0: 4, y1: 62 });
  assert.equal(personBox(new Float32Array(W * H).fill(200), W, H), null);
});

test("a top is placed on the torso wherever the person stands in the frame", () => {
  for (const [y0, y1] of [[2, 62], [30, 62], [20, 44]]) { // full frame, lower half (off-centre), small (wide shot)
    const before = photo(y0, y1);
    const top = bandChange(before, dress(before, y0, y1, 0.2, 0.48), W, H);
    assert.equal(placementVerdict("top", top).ok, true, `top at ${y0}-${y1}`);
    const misread = bandChange(before, dress(before, y0, y1, 0.55, 0.9), W, H); // the top rendered as a skirt
    assert.equal(placementVerdict("top", misread).ok, false, `misplaced top at ${y0}-${y1}`);
  }
});

test("nothing changed -> flagged", () => {
  const before = photo(2, 62);
  assert.equal(placementVerdict("bottom", bandChange(before, before, W, H)).ok, false);
});
