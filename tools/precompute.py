#!/usr/bin/env python3
"""Pre-make sample looks so judges can try the sample model + sample closet for free.

Runs the same chained try-on the app runs (bottom -> top -> outer, each result fed back
as the next person image) against the Clothsy AI API and writes
public/samples/looks/<hash>.jpg plus public/samples/looks.json keyed exactly like
src/lib/chain.js ("<personKey>|<id>+<id>...").

usage: CLOTHSY_API_KEY=... python3 tools/precompute.py plan.json
plan.json: {"person": {"key": "sample-ava", "file": "public/samples/people/ava.jpg"},
            "outfits": [["s-bottom-jeans", "s-top-white-tee"], ...]}
"""
import hashlib, json, os, sys, time, uuid, urllib.request, urllib.error

BASE = "https://api.clothsyai.fabricvton.com/api/v1"
KEY = os.environ["CLOTHSY_API_KEY"]
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
RANK = {"bottom": 0, "dress": 0, "top": 1, "outer": 2}


def req(method, path, body=None, headers=None, raw=None, ctype=None):
    h = {"Authorization": f"Bearer {KEY}", **(headers or {})}
    data = None
    if body is not None:
        data = json.dumps(body).encode(); h["Content-Type"] = "application/json"
    elif raw is not None:
        data = raw; h["Content-Type"] = ctype
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(BASE + path, data=data, method=method, headers=h), timeout=90) as r:
                return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            payload = json.loads(e.read() or b"{}")
            if e.code in (429, 500, 502, 503) and i < 3:
                time.sleep(int(e.headers.get("Retry-After") or 2 ** i)); continue
            return e.code, payload


def upload(path):
    b = "----cm" + uuid.uuid4().hex
    with open(path, "rb") as f:
        img = f.read()
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"img.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n").encode() + img + f"\r\n--{b}--\r\n".encode()
    st, d = req("POST", "/images", raw=body, ctype=f"multipart/form-data; boundary={b}")
    assert st == 201, (st, d)
    return d["id"]


def main():
    plan = json.load(open(sys.argv[1]))
    closet = {i["id"]: i for i in json.load(open(os.path.join(PUB, "samples/closet.json")))}
    shop = {i["id"]: i for i in json.load(open(os.path.join(PUB, "samples/shop.json")))}
    items = {**closet, **shop}
    idx_path = os.path.join(PUB, "samples/looks.json")
    index = json.load(open(idx_path)) if os.path.exists(idx_path) else {}
    os.makedirs(os.path.join(PUB, "samples/looks"), exist_ok=True)
    person = plan["person"]
    person_id = upload(os.path.join(ROOT, person["file"]))
    garment_ids = {}
    results = {}  # cacheKey -> resultUrl (fresh this run)
    spent = 0
    for outfit in plan["outfits"]:
        order = sorted((items[i] for i in outfit), key=lambda x: RANK[x["category"]])
        prev = None
        for n in range(len(order)):
            key = person["key"] + "|" + "+".join(x["id"] for x in order[: n + 1])
            if key in index and key not in results:
                # made in an earlier run: its Clothsy URL may have expired, so feed our copy by upload
                prev = ("file", os.path.join(PUB, index[key]["file"].lstrip("/")))
                continue
            if key in results:
                prev = ("url", results[key]); continue
            it = order[n]
            if it["id"] not in garment_ids:
                garment_ids[it["id"]] = upload(os.path.join(PUB, it["src"].lstrip("/")))
            if prev is None:
                personRef = {"personImageId": person_id}
            elif prev[0] == "url":
                personRef = {"personImageUrl": prev[1]}
            else:
                personRef = {"personImageId": upload(prev[1])}
            # new key whenever the garment photo changes, so a fixed photo isn't answered from the old try-on
            gsha = hashlib.sha256(open(os.path.join(PUB, it["src"].lstrip("/")), "rb").read()).hexdigest()[:12]
            idem = "pre-" + hashlib.sha256((key + gsha + str(prev) + os.environ.get("IDEM_SALT", "")).encode()).hexdigest()[:40]  # IDEM_SALT: deliberate re-roll of a bad result
            t0 = time.time()
            st, d = req("POST", "/tryons", body={**personRef, "garmentImageId": garment_ids[it["id"]], "title": it["title"], "consent": True}, headers={"Idempotency-Key": idem})
            if st != 202:
                print("START FAIL", key, st, d); break
            while True:
                time.sleep(2.5)
                st, g = req("GET", f"/tryons/{d['id']}")
                if g.get("status") in ("success", "failed"):
                    break
            ms = int((time.time() - t0) * 1000)
            if g["status"] != "success":
                print("FAILED", key, g.get("message")); break
            spent += 1
            fname = "samples/looks/" + hashlib.sha256(key.encode()).hexdigest()[:16] + ".jpg"
            with urllib.request.urlopen(g["resultUrl"], timeout=60) as r, open(os.path.join(PUB, fname), "wb") as f:
                f.write(r.read())  # exact bytes: keeps the AI label metadata
            index[key] = {"file": "/" + fname, "ms": ms}
            results[key] = g["resultUrl"]
            prev = ("url", g["resultUrl"])
            print(f"ok {ms/1000:.1f}s  {key}")
            json.dump(index, open(idx_path, "w"), indent=1)
    st, acct = req("GET", "/account")
    print("spent", spent, "credits left", acct.get("credits"))


if __name__ == "__main__":
    main()
