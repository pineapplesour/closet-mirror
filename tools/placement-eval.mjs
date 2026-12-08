// Runs the app's own placement check (src/lib/placement.js + placementVerdict) on the pairs from
// tools/placement_pairs.py, next to the old fixed-row version, and prints a markdown table.
// usage: python3 tools/placement_pairs.py | node tools/placement-eval.mjs
import { bandChange } from "../src/lib/placement.js";
import { placementVerdict } from "../src/lib/planner.js";

const W = 48, H = 64;
function fixedRows(a, b) { // the 5-7 December version: rows 10-30 torso, 34-58 legs, whole width
  const band = (y0, y1) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) { s += Math.abs(a[y * W + x] - b[y * W + x]); n++; } return s / n; };
  return { upper: band(10, 30), lower: band(34, 58) };
}
let input = "";
for await (const c of process.stdin) input += c;
const pairs = JSON.parse(input);
const tally = {};
const rows = [];
for (const p of pairs) {
  const now = bandChange(p.before, p.after, W, H);
  const old = fixedRows(p.before, p.after);
  const vNow = placementVerdict(p.category, now), vOld = placementVerdict(p.category, old);
  const right = (v) => v.ok !== p.misplaced; // flagged exactly when it was judged misplaced by eye
  const t = (tally[p.framing] ||= { n: 0, now: 0, old: 0 });
  t.n++; t.now += right(vNow); t.old += right(vOld);
  if (p.framing === "as-made") rows.push(`| ${p.key.replace("|", " · ")} | ${p.category} | ${now.upper.toFixed(1)} | ${now.lower.toFixed(1)} | ${p.misplaced ? "**no**" : "yes"} | ${vNow.ok ? "pass" : "**flagged**"} | ${vOld.ok ? "pass" : "flagged"} |`);
}
console.log("| Step (person · garments so far) | Added | Torso change | Legs change | Placed right? | Check now | Fixed rows (old) |");
console.log("| --- | --- | ---: | ---: | --- | --- | --- |");
console.log(rows.join("\n"));
console.log("\n| Framing | Steps | Correct verdicts, person box (now) | Correct verdicts, fixed rows (old) |");
console.log("| --- | ---: | ---: | ---: |");
for (const [k, t] of Object.entries(tally)) console.log(`| ${k} | ${t.n} | ${t.now}/${t.n} | ${t.old}/${t.n} |`);
