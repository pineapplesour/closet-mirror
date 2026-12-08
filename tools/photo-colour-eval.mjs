// Colour reading on ordinary photos (garment + background), with the app's own src/lib/color.js.
// A person named the acceptable colour names for each photo (tools/photo-colour-set.json, "accept").
// usage: python3 tools/photo_colour_px.py /tmp/photo-set | node tools/photo-colour-eval.mjs
import { readFileSync } from "node:fs";
import { dominantColor, nameColor, hex } from "../src/lib/color.js";

const set = JSON.parse(readFileSync(new URL("./photo-colour-set.json", import.meta.url)));
let input = "";
for await (const c of process.stdin) input += c;
const px = JSON.parse(input);
let first = 0, offered = 0;
console.log("| # | Photo | Acceptable names | First reading | Also offered | First right? | Right one offered? |");
console.log("| --- | --- | --- | --- | --- | --- | --- |");
for (const p of set) {
  const v = px[p.id];
  const r = dominantColor(Uint8ClampedArray.from(v.data), v.w, v.h);
  const nm = (rgb) => nameColor(rgb).name;
  const ok1 = p.accept.includes(nm(r.rgb));
  const okN = r.candidates.some((c) => p.accept.includes(nm(c.rgb)));
  first += ok1; offered += okN;
  console.log(`| ${p.id} | [${p.title.replace("File:", "").slice(0, 48)}](${p.page}) | ${p.accept.join(", ")} | ${nm(r.rgb)} ${hex(r.rgb)} | ${r.candidates.slice(1).map((c) => nm(c.rgb)).join(", ") || "-"} | ${ok1 ? "yes" : "**no**"} | ${okN ? "yes" : "**no**"} |`);
}
console.log(`\nFirst reading right: ${first}/${set.length}. Right colour among the one-tap choices: ${offered}/${set.length}.`);
