# Retrying a misplaced garment: does anything fix it?

Measured 8 December 2026 (10:28-10:36 UTC) with `tools/retry_eval.py`, 8 credits. Images in `tools/retry-results/`.

Our pre-made sample looks contain three real misplacements: a sage knit top, a cobalt blouse and a
white blouse were each drawn as a **skirt** (see `placement-check-data.md`). Before this test, one of
them had been re-rolled once with the same request (new idempotency key): same result. So the question
was whether the app should offer a smarter automatic retry. We tried every change we could make on our side,
one at a time, from the same "before" photo:

| Retry | What changed | Sage knit | Cobalt blouse | White blouse |
| --- | --- | --- | --- | --- |
| (earlier) re-roll | nothing (new idempotency key) | - | skirt | - |
| `title` | title spells out the kind: "... (a top, worn on the upper body and tucked or over the waistband)" (Clothsy's docs say the title tells the engine what it is placing) | skirt | skirt | skirt |
| `pad` | garment photo put on a 1.35x larger white square, so it no longer fills a tall frame like a skirt photo | skirt | skirt | skirt |
| `topfirst` | the top goes on the plain model photo first, before any bottom | - | - | grey band at the hips under her own tee |
| `topfirst` + another model | same, on Nia instead of Ava | - | - | white skirt |

| `newphoto` (later, 11:0x UTC) | a second museum photo of the same cobalt blouse (another view, on the dress form, grey background kept) | - | **white** skirt | - |

**0 of 9 retries fixed it**, and a different photo of the same blouse didn't either. Whatever goes wrong is tied to the garment photo, not to the title, the
framing, the layer order or the person. All three are museum photos of short-sleeved tops (no neck,
cut at the hem); other photos of the same kind of garment worked (black T-shirt on a hanger, light
blue shirt, oatmeal sweater). We can't predict from a photo which ones the engine will misread.

What the app does with this (since 8 December, commit after `a73b45b`):

- When a step is flagged, the main action is **"New photo of this piece"**, not "Retry". We can't promise
  a new photo works (the second cobalt-blouse photo didn't; the black T-shirt photographed on a hanger did),
  so the app says "might", but it is the only change we found that can matter, and it doesn't re-spend on a
  request that failed the same way every time. Retrying the
  same photo is still there as a small link, with its cost.
- The piece is remembered as misplaced (`engineMiss`, `src/lib/chain.js`). Its tile in the closet
  shows "!", and before any new paid try-on with it, the mirror says so and the button reads
  "Try anyway".
- A replaced photo gets a new revision in the cache key (`stepRef`), so every look with that piece is
  made again from the new photo, and only those steps.

## The placement check on these 9 new misplacements

`python3 tools/retry_pairs.py | node tools/placement-eval.mjs`

| Retry | Torso change | Legs change | Check |
| --- | ---: | ---: | --- |
| title · sage knit | 5.3 | 33.5 | flagged |
| title · cobalt blouse | 7.1 | 60.2 | flagged |
| title · white blouse | 33.2 | 96.4 | flagged |
| pad · sage knit | 4.9 | 34.3 | flagged |
| pad · cobalt blouse | 7.0 | 56.8 | flagged |
| pad · white blouse | 32.2 | 95.6 | flagged |
| topfirst · white blouse (Ava) | 23.2 | 3.1 | **pass (wrong)** |
| topfirst · white blouse (Nia) | 5.7 | 14.2 | flagged |
| newphoto · cobalt blouse | 56.3 | 91.7 | flagged |

8 of 9 flagged. The miss: the blouse became a light-grey band at the hips under the model's own grey
T-shirt. The torso changed (the tee got longer), so the placement check passes it, and the colour
check passes it too (the white blouse photo reads light grey, 3.2 from what was drawn). Neither check
can tell "a new garment on the torso" from "the old one, changed". A person looking at the picture can.
