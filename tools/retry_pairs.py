#!/usr/bin/env python3
"""Before/after pairs for the retry experiment (tools/retry-results/, made by tools/retry_eval.py),
in the format of tools/placement_pairs.py, so the app's placement check can be run on them:

usage: python3 tools/retry_pairs.py | node tools/placement-eval.mjs
Every retry result was judged misplaced by eye (the top came out as a skirt or a band at the hips).
"""
import json, os, sys
from PIL import Image
from placement_pairs import PUB, grey, bg_of  # noqa: F401

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "retry-results")


def main():
    out = []
    for key, v in json.load(open(os.path.join(HERE, "results.json"))).items():
        b = Image.open(os.path.join(PUB, v["before"].lstrip("/"))).convert("RGB")
        a = Image.open(os.path.join(HERE, v["file"])).convert("RGB").resize(b.size)
        out.append({"key": key, "garment": key.split("+")[-1], "category": "top", "framing": "as-made",
                    "before": grey(b), "after": grey(a), "misplaced": True})
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
