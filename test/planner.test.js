import test from "node:test";
import assert from "node:assert/strict";
import { harmony, nameColor, dominantColor } from "../src/lib/color.js";
import { combinations, planOutfits, analyzeCandidate, findGaps, layerOrder, scoreOutfit, typicalOutfitsPerPiece } from "../src/lib/planner.js";

const item = (id, category, rgb, extra = {}) => ({ id, title: id, category, color: { rgb, ...nameColor(rgb) }, warmth: 2, formality: 1, ...extra });
const closet = [
  item("white tee", "top", [245, 245, 242]),
  item("navy knit", "top", [32, 42, 78], { warmth: 3 }),
  item("red blouse", "top", [190, 40, 45], { formality: 2 }),
  item("blue jeans", "bottom", [70, 98, 140]),
  item("black trousers", "bottom", [25, 25, 28], { formality: 2 }),
  item("camel coat", "outer", [190, 145, 95], { warmth: 3, formality: 2 }),
];

test("names and neutrals", () => {
  assert.equal(nameColor([30, 40, 76]).name, "navy");
  assert.equal(nameColor([30, 40, 76]).neutral, true);
  assert.equal(nameColor([190, 35, 40]).neutral, false);
});

test("harmony: neutral anchor beats clashing hues", () => {
  const anchored = harmony([190, 35, 40], [30, 40, 75]).score;
  const clash = harmony([190, 35, 40], [205, 160, 40]).score; // red + mustard, ~50deg apart
  assert.ok(anchored > clash, `${anchored} > ${clash}`);
});

test("dominant colour ignores a white background", () => {
  const w = 20, h = 20, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, inside = x > 4 && x < 15 && y > 3 && y < 17;
    data.set(inside ? [32, 42, 78, 255] : [250, 250, 250, 255], i);
  }
  const { rgb } = dominantColor(data, w, h);
  assert.equal(nameColor(rgb).name, "navy");
});

test("combinations: tops x bottoms, each with and without outer", () => {
  assert.equal(combinations(closet).length, 3 * 2 * 2);
});

test("cold rainy day prefers a layer", () => {
  const [best] = planOutfits(closet, { tempC: 6, rain: true, occasion: "work", today: "2026-12-10" });
  assert.ok(best.items.some((i) => i.category === "outer"));
});

test("recently worn pieces rank lower", () => {
  const worn = closet.map((i) => (i.id === "white tee" ? { ...i, wears: ["2026-12-10"] } : i));
  const a = scoreOutfit([worn[0], worn[3]], { today: "2026-12-10" });
  const b = scoreOutfit([closet[0], closet[3]], { today: "2026-12-10" });
  assert.ok(a.score < b.score);
});

test("candidate analysis flags duplicates and counts unlocked outfits", () => {
  const dup = analyzeCandidate(closet, item("another navy knit", "top", [34, 44, 80]));
  assert.equal(dup.tone, "skip");
  const skirt = analyzeCandidate(closet, item("beige skirt", "bottom", [210, 190, 160]), { price: 60 });
  assert.ok(skirt.unlocked >= 3, String(skirt.unlocked));
  assert.equal(skirt.tone, "buy");
  assert.ok(skirt.costPerOutfit > 0);
});

test("gap finder suggests a piece per category", () => {
  const g = findGaps(closet);
  assert.ok(g.ideas.length >= 2);
  assert.ok(g.ideas[0].added > 0);
});

test("layer order: bottom, top, outer", () => {
  assert.deepEqual(layerOrder([closet[5], closet[0], closet[3]]).map((i) => i.category), ["bottom", "top", "outer"]);
});

import { placementVerdict } from "../src/lib/planner.js";
test("placement check uses measured band changes from real results", () => {
  // numbers measured on real Clothsy results, see tools/placement-check-data.md
  assert.equal(placementVerdict("top", { upper: 13.7, lower: 0.7 }).ok, true);
  assert.equal(placementVerdict("top", { upper: 3.8, lower: 9.4 }).ok, false);
  assert.equal(placementVerdict("bottom", { upper: 3.0, lower: 13.0 }).ok, true);
  assert.equal(placementVerdict("outer", { upper: 11.1, lower: 0.7 }).ok, true);
  assert.equal(placementVerdict("top", { upper: 0.5, lower: 0.4 }).ok, false);
});

import { works } from "../src/lib/planner.js";
test("a combination needs agreeing colours and dress level", () => {
  const tee = item("tee", "top", [245, 245, 242], { formality: 1 });
  const trousers = item("trousers", "bottom", [25, 25, 28], { formality: 3 });
  const jeans = item("jeans", "bottom", [70, 98, 140], { formality: 1 });
  assert.equal(works([jeans, tee]), true);
  assert.equal(works([trousers, tee]), false); // casual tee with dressy trousers: two steps apart
});

test("buy bar scales with the closet: a typical piece of the same type is the yardstick", () => {
  // In this closet each bottom is in a few good outfits; a candidate bottom is judged against that median.
  const t = typicalOutfitsPerPiece(closet, "bottom");
  assert.equal(t.sameCategory, true);
  assert.ok(t.median >= 1);
  const weak = analyzeCandidate(closet, item("mustard skirt", "bottom", [205, 160, 40], { formality: 3 }));
  assert.ok(weak.unlocked < t.median || weak.tone === "skip", "a hard-to-pair piece doesn't clear the bar");
  assert.notEqual(weak.tone, "buy");
  const strong = analyzeCandidate(closet, item("beige skirt", "bottom", [210, 190, 160]));
  assert.ok(strong.unlocked >= strong.typical.median);
  assert.equal(strong.tone, "buy");
});

import { gradeOutfit } from "../src/lib/planner.js";
test("grades follow the factors, not a percentage", () => {
  assert.equal(gradeOutfit({ parts: { color: 0.9, weather: 0.85, occasion: 1, rotation: 1 } }).grade, "Great");
  assert.equal(gradeOutfit({ parts: { color: 0.9, weather: 0.6, occasion: 1, rotation: 1 } }).grade, "Good");
  assert.equal(gradeOutfit({ parts: { color: 0.9, weather: 0.3, occasion: 1, rotation: 1 } }).grade, "OK");
  assert.equal(gradeOutfit({ parts: { color: 0.4, weather: 0.3, occasion: 1, rotation: 1 } }).grade, "Stretch");
  const f = gradeOutfit({ parts: { color: 0.9, weather: 0.6, occasion: 0.2, rotation: 1 } }).factors;
  assert.deepEqual(f.map((x) => x.level), ["good", "fair", "weak", "good"]);
});

import { kindOf } from "../src/lib/planner.js";
test("near-duplicates must be the same kind of garment, not just the same colour", () => {
  const owned = [
    item("White crew-neck T-shirt", "top", [244, 244, 240]),
    item("Black crew-neck T-shirt", "top", [24, 24, 26]),
    item("Blue jeans", "bottom", [70, 98, 140]),
    item("Black trousers", "bottom", [25, 25, 28], { formality: 2 }),
  ];
  assert.equal(kindOf(owned[0]), "tee");
  assert.equal(kindOf(item("White camp-collar blouse", "top", [236, 235, 228])), "shirt");
  assert.equal(kindOf(item("Oatmeal turtleneck sweater", "top", [210, 190, 160])), "knit");
  assert.equal(kindOf(item("Denim A-line skirt", "bottom", [75, 100, 140])), "skirt");
  assert.equal(kindOf(item("Beige trench coat", "outer", [210, 190, 160])), "coat");
  // white blouse vs white tee: different kind, not a duplicate
  const blouse = analyzeCandidate(owned, item("White camp-collar blouse", "top", [236, 235, 228], { formality: 2 }));
  assert.equal(blouse.duplicates.length, 0);
  assert.notEqual(blouse.tone, "skip");
  // black tee vs black tee: duplicate
  const tee = analyzeCandidate(owned, item("Black T-shirt with red trim", "top", [24, 24, 26]));
  assert.equal(tee.tone, "skip");
  // a dressy item is not a duplicate of a casual one of the same kind (two levels apart)
  const gown = analyzeCandidate(owned, item("Black silk T-shirt", "top", [24, 24, 26], { formality: 3 }));
  assert.equal(gown.duplicates.length, 0);
  // the user can set the kind when the title doesn't say
  assert.equal(kindOf({ category: "top", title: "Favourite", kind: "knit" }), "knit");
});
