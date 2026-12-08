#!/usr/bin/env python3
"""Dump before/after RGB pairs (48x64, like the browser check) for every pre-made sample step, with the
added garment's photo colour (photoRgb: read from the garment photo by the app's own
dominantColor, the same reading done on upload). Output: JSON for tools/color-eval.mjs.

usage: python3 tools/color_pairs.py > /tmp/color-pairs.json
"""
import json, os, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
W, H = 48, 64


def rgb(img):
    return [c for p in img.convert("RGB").resize((W, H), Image.BILINEAR).get_flattened_data() for c in p]


def main():
    looks = json.load(open(os.path.join(PUB, "samples/looks.json")))
    people = {p["key"]: p for p in json.load(open(os.path.join(PUB, "samples/people.json")))}
    items = {i["id"]: i for f in ("closet", "shop") for i in json.load(open(os.path.join(PUB, f"samples/{f}.json")))}
    out = []
    for key, v in sorted(looks.items()):
        person, ids = key.split("|")
        ids = ids.split("+")
        prev_key = person + "|" + "+".join(ids[:-1]) if len(ids) > 1 else None
        if prev_key and prev_key not in looks:
            continue
        before = Image.open(os.path.join(PUB, (looks[prev_key]["file"] if prev_key else people[person]["src"]).lstrip("/")))
        after = Image.open(os.path.join(PUB, v["file"].lstrip("/"))).resize(before.size)
        g = items[ids[-1]]
        out.append({"key": key, "garment": g["id"], "category": g["category"], "rgb": g["photoRgb"], "label_rgb": g["rgb"],
                    "before": rgb(before), "after": rgb(after), "placement": v.get("placement", {"ok": True})})
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
