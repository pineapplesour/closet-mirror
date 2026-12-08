// Runs the app's own colour check (src/lib/colorcheck.js) on the pairs from tools/color_pairs.py and
// prints markdown tables.
// 1) Real results: compared with the garment photo's colour (the same colour reading the app does on
//    upload, src/lib/color.js dominantColor). We looked at every result; the DIFFERENT env var lists
//    steps judged to have come out in another colour.
// 2) Simulated recolours: none of the real results changed colour, so to see whether the check catches
//    a recolour at all, the changed pixels of each real result are recoloured (hue turned 90 and 180
//    degrees in Lab; for near-neutral garments, lightness moved 35 instead) and checked again.
// usage: python3 tools/color_pairs.py | DIFFERENT='[...]' node tools/color-eval.mjs [limit]
import { wornColor, colorVerdict, COLOR_LIMIT, COLOR_BANDS, labToRgb } from "../src/lib/colorcheck.js";
import { personBox } from "../src/lib/placement.js";
import { nameColor, hex, srgbToLab } from "../src/lib/color.js";

const W = 48, H = 64;
const limit = Number(process.argv[2] || COLOR_LIMIT);
const different = new Set(JSON.parse(process.env.DIFFERENT || "[]"));
let input = "";
for await (const c of process.stdin) input += c;
const pairs = JSON.parse(input).filter((p) => p.placement.ok); // misplaced steps are flagged by the placement check

function recolour(p, mode) {
  const g = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = 0.299 * p.before[i * 3] + 0.587 * p.before[i * 3 + 1] + 0.114 * p.before[i * 3 + 2];
  const box = personBox(g, W, H) || { x0: 0, x1: W, y0: 0, y1: H };
  const [f0, f1] = COLOR_BANDS[p.category];
  const bh = box.y1 - box.y0;
  const out = p.after.slice();
  const neutral = Math.hypot(...srgbToLab(p.rgb).slice(1)) < 15;
  for (let y = Math.floor(box.y0 + (f0 - 0.08) * bh); y < Math.ceil(box.y0 + (f1 + 0.08) * bh); y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    const b = srgbToLab(p.before.slice(i, i + 3)), a = srgbToLab(p.after.slice(i, i + 3));
    if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= 18) continue;
    let [L, A, B] = a;
    if (neutral) { L = L > 50 ? L - 35 : L + 35; A += 25; B -= 25; } // grey -> tinted, light <-> dark
    else { const t = (mode * Math.PI) / 180; [A, B] = [A * Math.cos(t) - B * Math.sin(t), A * Math.sin(t) + B * Math.cos(t)]; }
    out.splice(i, 3, ...labToRgb([L, A, B]));
  }
  return out;
}

const rows = [];
let n = 0, agree = 0, fp = 0, fn = 0, unknown = 0;
const sim = { 45: [0, 0], 90: [0, 0], 180: [0, 0] };
for (const p of pairs) {
  const v = colorVerdict(p.rgb, wornColor(p.before, p.after, W, H, p.category), limit);
  const isDiff = different.has(p.key);
  if (!v.known) { unknown++; continue; }
  n++;
  if (!v.ok === isDiff) agree++; else if (isDiff) fn++; else fp++;
  rows.push(`| ${p.key.replace("|", " · ")} | ${nameColor(p.rgb).name} ${hex(p.rgb)} | ${nameColor(v.worn).name} ${hex(v.worn)} | ${v.delta} | ${isDiff ? "**no**" : "yes"} | ${v.ok ? "same" : "**different**"} |`);
  for (const mode of [45, 90, 180]) {
    const s = colorVerdict(p.rgb, wornColor(p.before, recolour(p, mode), W, H, p.category), limit);
    sim[mode][0]++; if (s.known && !s.ok) sim[mode][1]++;
  }
}
console.log("| Step (person · garments so far) | Garment photo colour | Closest worn colour found | Difference | Same colour (by eye)? | Check |");
console.log("| --- | --- | --- | ---: | --- | --- |");
console.log(rows.join("\n"));
console.log(`\nLimit ${limit}. Real results: ${agree}/${n} verdicts agree with the by-eye judgement (${fp} false alarms, ${fn} missed); ${unknown} changed too little to tell.`);
console.log(`Simulated recolours caught (hue turned; neutrals get lightness +-35 and a tint instead): ${Object.entries(sim).map(([m, [t, c]]) => `${m}° ${c}/${t}`).join(", ")}.`);
console.log(`Largest difference on a real result: ${Math.max(...rows.map((r) => Number(r.split(" | ")[3])))}`);
