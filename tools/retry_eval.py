#!/usr/bin/env python3
"""Can a misplaced top be fixed by retrying with a clearer request?

The three real misplacements in public/samples/looks.json (a top drawn as a skirt) are re-run
from the same "before" photo with one change at a time:
  title  - the title spells out the garment kind and where it is worn (Clothsy's docs say the
           title tells the engine what kind of garment it is placing)
  pad    - the garment photo is placed on a wider white canvas with room above and below, so a
           top photographed hem-to-collar no longer fills a tall frame like a skirt would

  topfirst - the top goes on the plain photo first (before the bottom)
  newphoto - a different photo of the same garment (NEWPHOTO=path), as the app now advises

usage: CLOTHSY_API_KEY=... python3 tools/retry_eval.py title|pad|topfirst|newphoto [out_dir] [item_id]
Results go to out_dir (default /tmp/retry-eval) as <variant>-<item>.jpg plus results.json.
"""
import hashlib, io, json, os, sys, time, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from precompute import PUB, req, upload  # noqa: E402

CASES = [
    ("sample-ava|s-bottom-denim-skirt", "s-top-sage-knit"),
    ("sample-ava|s-bottom-black-trousers", "s-top-cobalt-blouse"),
    ("sample-ava|s-bottom-cobalt-skirt", "s-top-white-blouse"),
]


def clear_title(item):
    """Same idea as clearTitle() in src/lib/chain.js."""
    t = item["title"]
    return f"{t} (a top, worn on the upper body and tucked or over the waistband)"


def padded(path):
    from PIL import Image
    im = Image.open(path).convert("RGB")
    w, h = im.size
    W = H = int(max(w, h) * 1.35)
    out = Image.new("RGB", (W, H), "white")
    out.paste(im, ((W - w) // 2, (H - h) // 2))
    buf = io.BytesIO(); out.save(buf, "JPEG", quality=92)
    tmp = f"/tmp/retry-pad-{os.path.basename(path)}"
    open(tmp, "wb").write(buf.getvalue())
    return tmp


def main():
    variant = sys.argv[1]
    out_dir = sys.argv[2] if len(sys.argv) > 2 else "/tmp/retry-eval"
    os.makedirs(out_dir, exist_ok=True)
    looks = json.load(open(os.path.join(PUB, "samples/looks.json")))
    items = {i["id"]: i for f in ("closet", "shop") for i in json.load(open(os.path.join(PUB, f"samples/{f}.json")))}
    res_path = os.path.join(out_dir, "results.json")
    results = json.load(open(res_path)) if os.path.exists(res_path) else {}
    only = sys.argv[3] if len(sys.argv) > 3 else None
    for before_key, item_id in CASES:
        if only and item_id != only: continue
        it = items[item_id]
        before = os.path.join(PUB, looks[before_key]["file"].lstrip("/"))
        if variant == "topfirst":  # the top goes on the plain photo first, before any bottom
            before_key = before_key.split("|")[0]
            person = os.environ.get("PERSON", before_key.replace("sample-", ""))  # PERSON=nia: another model
            before_key = "sample-" + person
            before = os.path.join(PUB, "samples/people", person + ".jpg")
        garment = os.path.join(PUB, it["src"].lstrip("/"))
        title = it["title"]
        if variant == "title": title = clear_title(it)
        if variant == "pad": garment = padded(garment)
        if variant == "newphoto":  # another photo of the same garment: NEWPHOTO=path (only that item is run)
            garment = os.environ["NEWPHOTO"]
        pid, gid = upload(before), upload(garment)
        idem = "retry-" + hashlib.sha256(f"{variant}|{before_key}|{item_id}|{title}".encode()).hexdigest()[:40]
        t0 = time.monotonic()
        st, d = req("POST", "/tryons", body={"personImageId": pid, "garmentImageId": gid, "title": title, "consent": True}, headers={"Idempotency-Key": idem})
        assert st == 202, (st, d)
        while True:
            time.sleep(2.5)
            st, g = req("GET", f"/tryons/{d['id']}")
            if g.get("status") in ("success", "failed"): break
        ms = int((time.monotonic() - t0) * 1000)
        name = f"{variant}-{item_id}.jpg"
        if g["status"] == "success":
            with urllib.request.urlopen(g["resultUrl"], timeout=60) as r, open(os.path.join(out_dir, name), "wb") as f:
                f.write(r.read())
        results[f"{variant}|{before_key}+{item_id}"] = {"status": g["status"], "ms": ms, "file": name, "title": title, "before": os.path.relpath(before, PUB)}
        print(variant, item_id, g["status"], f"{ms/1000:.1f}s")
        json.dump(results, open(res_path, "w"), indent=1)
    st, acct = req("GET", "/account")
    print("credits left", acct.get("credits"))


if __name__ == "__main__":
    main()
