# Placement check - measured data

The check (`src/lib/placement.js`, rules in `placementVerdict`, `src/lib/planner.js`) compares a 48x64 greyscale
copy of the photo before and after one layer. It finds the person's bounding box (pixels that stand out from
the median border colour), then takes the mean change in a torso band (18-50 % of the person's height) and a
legs band (52-92 %). It flags a top or jacket that changed the legs at least 1.5x more than the torso, trousers
or skirts that changed the torso 1.5x more than the legs, and layers that changed almost nothing.

How the numbers below were made: `tools/placement_pairs.py` turns every pre-made sample step into a
before/after pair, and `tools/placement-eval.mjs` runs the app's own JavaScript on them. "Placed right?" is a
person's judgement after looking at each result. To test framings real phone photos have, each pair was also
transformed the same way before and after: a wide shot (person at 60 % size, centred) and an off-centre shot
(person at 75 % size, bottom-right). "Fixed rows" is the 5-7 December version (rows 10-30 / 34-58 of the
frame), scored with the same rules.

```
MISPLACED='["sample-ava|s-bottom-denim-skirt+s-top-sage-knit","sample-ava|s-bottom-black-trousers+s-top-cobalt-blouse","sample-ava|s-bottom-cobalt-skirt+s-top-white-blouse"]' \
  python3 tools/placement_pairs.py | node tools/placement-eval.mjs
```

**Held-out check (8 December 2026, during the submission period).** The 1.5x margin and the bands were set
on the first 38 steps. Seven more steps were made afterwards (pre-made looks for the corrected sample
catalogue). A person judged one of them misplaced (the white camp-collar blouse, rendered as a white skirt
over the cobalt skirt); the check flagged exactly that one and passed the other six, in all three framings.
That includes a garment photo that keeps its background (black T-shirt on a hanger in front of a wardrobe),
which the engine dressed correctly.

Real Clothsy AI results, four AI-generated sample models, 5 and 8 December 2026 (45 steps; the last 7 made after the margin was fixed):

| Step (person · garments so far) | Added | Torso change | Legs change | Placed right? | Check now | Fixed rows (old) |
| --- | --- | ---: | ---: | --- | --- | --- |
| sample-ava · s-bottom-black-trousers | bottom | 12.0 | 31.8 | yes | pass | pass |
| sample-ava · s-bottom-black-trousers+s-top-cobalt-blouse | top | 7.3 | 60.4 | **no** | **flagged** | flagged |
| sample-ava · s-bottom-black-trousers+s-top-lightblue-shirt | top | 13.3 | 0.7 | yes | pass | pass |
| sample-ava · s-bottom-black-trousers+s-top-lightblue-shirt+s-outer-acidwash-denim-jacket | outer | 29.5 | 0.5 | yes | pass | pass |
| sample-ava · s-bottom-black-trousers+s-top-lightblue-shirt+s-outer-olive-jacket | outer | 55.2 | 0.6 | yes | pass | pass |
| sample-ava · s-bottom-black-trousers+s-top-oatmeal-sweater | top | 40.2 | 0.7 | yes | pass | pass |
| sample-ava · s-bottom-blue-jeans | bottom | 9.0 | 44.6 | yes | pass | pass |
| sample-ava · s-bottom-cobalt-skirt | bottom | 12.8 | 61.4 | yes | pass | pass |
| sample-ava · s-bottom-cobalt-skirt+s-top-black-tshirt | top | 64.6 | 0.9 | yes | pass | pass |
| sample-ava · s-bottom-cobalt-skirt+s-top-black-tshirt+s-outer-acidwash-denim-jacket | outer | 56.6 | 1.5 | yes | pass | pass |
| sample-ava · s-bottom-cobalt-skirt+s-top-black-tshirt+s-outer-olive-jacket | outer | 26.3 | 1.5 | yes | pass | pass |
| sample-ava · s-bottom-cobalt-skirt+s-top-oatmeal-sweater | top | 37.8 | 0.9 | yes | pass | pass |
| sample-ava · s-bottom-cobalt-skirt+s-top-oatmeal-sweater+s-outer-brown-corduroy-blazer | outer | 67.3 | 1.9 | yes | pass | pass |
| sample-ava · s-bottom-cobalt-skirt+s-top-white-blouse | top | 33.0 | 96.5 | **no** | **flagged** | flagged |
| sample-ava · s-bottom-denim-skirt | bottom | 10.7 | 48.1 | yes | pass | pass |
| sample-ava · s-bottom-denim-skirt+s-top-black-tee-trim | top | 75.6 | 0.8 | yes | pass | pass |
| sample-ava · s-bottom-denim-skirt+s-top-black-tshirt | top | 81.8 | 0.9 | yes | pass | pass |
| sample-ava · s-bottom-denim-skirt+s-top-black-tshirt+s-outer-acidwash-denim-jacket | outer | 55.1 | 1.1 | yes | pass | pass |
| sample-ava · s-bottom-denim-skirt+s-top-black-tshirt+s-outer-olive-jacket | outer | 30.2 | 1.0 | yes | pass | pass |
| sample-ava · s-bottom-denim-skirt+s-top-lightblue-shirt | top | 13.6 | 0.7 | yes | pass | pass |
| sample-ava · s-bottom-denim-skirt+s-top-lightblue-shirt+s-outer-olive-jacket | outer | 53.0 | 1.1 | yes | pass | pass |
| sample-ava · s-bottom-denim-skirt+s-top-oatmeal-sweater | top | 44.8 | 1.0 | yes | pass | pass |
| sample-ava · s-bottom-denim-skirt+s-top-sage-knit | top | 5.0 | 34.5 | **no** | **flagged** | flagged |
| sample-ava · s-bottom-navy-trousers | bottom | 11.3 | 26.0 | yes | pass | pass |
| sample-ava · s-bottom-navy-trousers+s-top-lightblue-shirt | top | 12.6 | 0.8 | yes | pass | pass |
| sample-ava · s-dress-navy-shirtdress | dress | 83.8 | 45.8 | yes | pass | pass |
| sample-ava · s-dress-navy-shirtdress+s-outer-beige-trench | outer | 61.9 | 25.9 | yes | pass | pass |
| sample-ava · s-dress-periwinkle-sleeveless | dress | 75.0 | 44.8 | yes | pass | pass |
| sample-ava · s-dress-periwinkle-sleeveless+s-outer-acidwash-denim-jacket | outer | 45.0 | 0.8 | yes | pass | pass |
| sample-ava · s-dress-periwinkle-sleeveless+s-outer-brown-corduroy-blazer | outer | 60.0 | 0.8 | yes | pass | pass |
| sample-dev · s-bottom-black-trousers | bottom | 1.5 | 44.1 | yes | pass | pass |
| sample-dev · s-bottom-black-trousers+s-top-lightblue-shirt | top | 20.6 | 5.8 | yes | pass | pass |
| sample-dev · s-bottom-blue-jeans | bottom | 1.5 | 24.4 | yes | pass | pass |
| sample-dev · s-bottom-blue-jeans+s-top-white-tshirt | top | 9.9 | 10.5 | yes | pass | pass |
| sample-dev · s-bottom-blue-jeans+s-top-white-tshirt+s-outer-brown-corduroy-blazer | outer | 101.3 | 8.3 | yes | pass | pass |
| sample-marisol · s-bottom-blue-jeans | bottom | 0.7 | 14.8 | yes | pass | pass |
| sample-marisol · s-bottom-blue-jeans+s-top-white-tshirt | top | 70.1 | 8.0 | yes | pass | pass |
| sample-marisol · s-bottom-blue-jeans+s-top-white-tshirt+s-outer-olive-jacket | outer | 71.2 | 6.2 | yes | pass | pass |
| sample-marisol · s-dress-grey-shift | dress | 15.8 | 24.8 | yes | pass | pass |
| sample-marisol · s-dress-grey-shift+s-outer-brown-corduroy-blazer | outer | 29.7 | 1.4 | yes | pass | pass |
| sample-nia · s-bottom-black-trousers | bottom | 13.2 | 9.8 | yes | pass | pass |
| sample-nia · s-bottom-black-trousers+s-top-lightblue-shirt | top | 13.8 | 1.0 | yes | pass | pass |
| sample-nia · s-bottom-black-trousers+s-top-lightblue-shirt+s-outer-brown-corduroy-blazer | outer | 35.6 | 1.1 | yes | pass | pass |
| sample-nia · s-bottom-cobalt-skirt | bottom | 11.3 | 23.8 | yes | pass | pass |
| sample-nia · s-bottom-cobalt-skirt+s-top-black-tshirt | top | 26.6 | 0.7 | yes | pass | pass |

| Framing | Steps | Correct verdicts, person box (now) | Correct verdicts, fixed rows (old) |
| --- | ---: | ---: | ---: |
| as-made | 45 | 45/45 | 45/45 |
| wide | 45 | 45/45 | 40/45 |
| off-centre | 45 | 45/45 | 36/45 |
