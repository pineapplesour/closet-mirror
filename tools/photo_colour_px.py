#!/usr/bin/env python3
"""Download the photo set in tools/photo-colour-set.json (Wikimedia Commons thumbnails, garments photographed
with their backgrounds: hangers, doors, wardrobes, studio backdrops, dress forms) into DIR and print 64 px RGBA
copies, the size the app reads colour from (src/lib/image.js garmentColor), as JSON for tools/photo-colour-eval.mjs.

usage: python3 tools/photo_colour_px.py /tmp/photo-set > /tmp/photo-px.json
"""
import json, os, sys, urllib.request
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
dest = sys.argv[1]
os.makedirs(dest, exist_ok=True)
out = {}
for p in json.load(open(os.path.join(HERE, "photo-colour-set.json"))):
    path = os.path.join(dest, p["id"] + ".jpg")
    if not os.path.exists(path):
        req = urllib.request.Request(p["thumb"] if "/thumb/" in p["thumb"] else p["thumb"], headers={"User-Agent": "closet-mirror-eval/0.1"})
        open(path, "wb").write(urllib.request.urlopen(req).read())
    im = Image.open(path).convert("RGBA")
    s = 64 / max(im.size)
    im = im.resize((max(8, round(im.width * s)), max(8, round(im.height * s))))
    out[p["id"]] = {"w": im.width, "h": im.height, "data": list(im.tobytes())}
json.dump(out, sys.stdout)
