#!/usr/bin/env python3
"""Dump before/after greyscale pairs (48x64, like the browser check) for every pre-made sample step.

Each step in public/samples/looks.json is "<person>|<id>+<id>+...": the image before it is the step
one garment shorter (or the person photo). The garment added is the last id; its category is the
id prefix. Besides the photo as made, two framings a real user photo might have are simulated by
transforming before and after the same way: a wide shot (person at 60 % size) and an off-centre
shot (person in the lower-right of the frame). Output: JSON for tools/placement-eval.mjs.

usage: python3 tools/placement_pairs.py > /tmp/pairs.json
"""
import json, os, sys
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
W, H = 48, 64


def grey(img):
    return list(img.convert("L").resize((W, H), Image.BILINEAR).getdata())


def bg_of(img):
    small = img.convert("RGB").resize((32, 32))
    px = [small.getpixel((x, 0)) for x in range(32)] + [small.getpixel((x, 31)) for x in range(32)]
    px.sort(key=sum)
    return px[len(px) // 2]


def framed(img, kind, bg):
    w, h = img.size
    if kind == "as-made":
        return img
    canvas = Image.new("RGB", (w, h), bg)
    if kind == "wide":
        s = img.resize((int(w * 0.6), int(h * 0.6)))
        canvas.paste(s, ((w - s.width) // 2, (h - s.height) // 2))
    elif kind == "off-centre":
        s = img.resize((int(w * 0.75), int(h * 0.75)))
        canvas.paste(s, (w - s.width, h - s.height))
    return canvas


def main():
    looks = json.load(open(os.path.join(PUB, "samples/looks.json")))
    people = {p["key"]: p for p in json.load(open(os.path.join(PUB, "samples/people.json")))}
    out = []
    for key, v in sorted(looks.items()):
        person, ids = key.split("|")
        ids = ids.split("+")
        prev_key = person + "|" + "+".join(ids[:-1]) if len(ids) > 1 else None
        if prev_key and prev_key not in looks:
            continue
        before_path = os.path.join(PUB, (looks[prev_key]["file"] if prev_key else people[person]["src"]).lstrip("/"))
        after_path = os.path.join(PUB, v["file"].lstrip("/"))
        b = Image.open(before_path).convert("RGB")
        a = Image.open(after_path).convert("RGB").resize(b.size)
        bg = bg_of(b)
        category = ids[-1].split("-")[1]
        for kind in ("as-made", "wide", "off-centre"):
            out.append({"key": key, "garment": ids[-1], "category": category, "framing": kind,
                        "before": grey(framed(b, kind, bg)), "after": grey(framed(a, kind, bg)),
                        "misplaced": key in MISPLACED})
    json.dump(out, sys.stdout)


# Steps a person looked at and judged wrong (garment on the wrong body part). Filled in by hand
# after looking at every result; see tools/placement-check-data.md.
MISPLACED = set(json.loads(os.environ.get("MISPLACED", "[]")))

if __name__ == "__main__":
    main()
