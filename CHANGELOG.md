# Changelog

Times are UTC unless marked. The submission period opened on 8 December 2026 at 09:00 UTC (18:00 KST).

## Before the submission period (5 December - 8 December 2026, 09:00 UTC)

### 5-7 December 2026
- Outfit planner (weather, occasion, colour harmony, rotation), colour extraction, buy check, gap finder.
- Layered try-on on the Clothsy AI API with per-step caching and idempotency.
- Placement check for misplaced garments.
- Sample closet (Wikimedia Commons photos, garments cut out onto white) and an AI-generated sample model.
- Cloudflare Pages deployment with per-visitor and per-day live try-on limits.

### 8 December 2026, 05:10-06:30 UTC (still before the period opened)
- **Judge access and a reserved credit pool.** Public live try-ons now stop when the account is down to 40 credits; a judge code (sent as `X-Judge-Code`, or opened with `?judge=` in the test link) skips the public limits and can use that reserve. Public limits: 4 per visitor and 8 in total per UTC day (`functions/_lib/server.js`).
- **Server logic split out and tested.** Routing, consent record check, idempotent counting and both credit pools moved from the Pages Function into `functions/_lib/server.js`; `test/server.test.js` covers consent refusal, malformed keys, retries counted once, per-visitor/daily caps, judge reserve, hard floor, `Retry-After` pass-through and the result-proxy allow-list.
- **Chained try-on tested.** `test/chain.test.js` runs `runChain` against an in-memory IndexedDB and a fake API: layer order, each result fed into the next step, one shared paid step for sibling outfits, stable idempotency keys across a 503 retry, a fresh key after a failed try-on, and the upload fallback after `IMAGE_DOWNLOAD_FAILED`.
- **Placement check measured inside the person's box.** The torso and leg bands are now fractions of the person's bounding box (found against the background colour) instead of fixed rows of the frame, so the check also works on wide or off-centre photos (`src/lib/placement.js`, `test/placement.test.js`, measured in `tools/placement-check-data.md`).
- **"Buy?" threshold tied to the closet.** A new piece is "worth it" when it adds at least as many good outfits as the median piece of the same type you already own (`typicalOutfitsPerPiece`), instead of a fixed "3 outfits". The verdict shows that yardstick.
- **Sample shop shows "no" too.** Added a sage knit (adds fewer outfits than a typical top: "think twice") and a white blouse (same colour as a white tee you own: "skip").
- **Sample closet photos.** The jeans and denim skirt were cut off their black backdrop and dress form onto white.
- **More sample models and looks.** Three more AI-generated sample models (Marisol and Dev generated on 8 December, Nia on 5 December; different body types, skin tones, a man) and pre-made looks for each, plus complete three-piece looks and the best look for every shop item on Ava.
- **Sources in the app.** Me → Sources credits Clothsy AI, the AI-generated sample models, Wikimedia Commons photos and Open-Meteo; Today credits Open-Meteo when live weather is used.

## During the submission period (from 8 December 2026, 09:00 UTC)

Times below are commit times (UTC); each entry lists what that commit contains. Work started at 09:15 UTC.

### 8 December 2026, commit 0fc8bc5 (09:21 UTC)
- **Colour check after every try-on step.** `src/lib/colorcheck.js` finds the garment as worn (pixels that changed in the body band where it belongs, three colour clusters) and compares it with the colour read from the garment photo, lightness counting half. Over the limit, the step shows both swatches and "colour came out different"; it never blocks. Runs on live, saved and pre-made steps (`src/lib/chain.js`, `test/colorcheck.test.js`).
- **Measured on all 36 real results then available, plus simulated recolours** (`tools/color_pairs.py`, `tools/color-eval.mjs`, `tools/color-check-data.md`): 36/36 agree with our by-eye judgement; recolours of 90 and 180 degrees caught 36/36, 45 degrees 31/36. The limit was tuned on the same results; stated in the doc.
- **Sample catalogue colours corrected.** The first version of the check (against catalogue colours) flagged 12 of 36 results; every one turned out to be a hand-typed catalogue colour that didn't match its photo, not an engine error. Items now carry `photoRgb` (read from the photo); four names/colours were fixed: oatmeal → heather khaki sweater, olive → taupe chore jacket, periwinkle → indigo dress, brown blazer colour darkened to match.

### 8 December 2026, commit 575f882 (09:22 UTC)
- **Outfit grade instead of "% match".** Each factor (colours, weather, occasion, not worn lately) is good, fair or weak and the card shows the grade that follows (Great / Good / OK / Stretch) with the factor checks; suggestions are listed in grade order (`gradeOutfit`, `src/lib/planner.js`).

### 8 December 2026, commit 30b4bc3 (09:30 UTC)
- **Colour reading on ordinary photos measured.** 29 Commons photos with their backgrounds (studio greys, dress forms, doors, wardrobes, hangers), acceptable colour names written down per photo (`tools/photo-colour-set.json`, `tools/photo-colour-eval.mjs`, `tools/color-photo-data.md`). First reading right 23/29 before, 24/29 now; the right colour is among the one-tap choices 26/29.
- **Background with several colours** is masked (every border colour covering 8 %), the garment cluster is centre-weighted, "raspberry" added to the colour names.
- **One-tap colour choices when adding a piece** ("Or one of these from the photo"); a pick also becomes the colour the try-on colour check uses.
- **"Buy?" duplicates need the same kind of garment.** Tops are T-shirt / shirt or blouse / knit, bottoms trousers / skirt, layers jacket / coat / blazer (read from the name, settable when adding a piece), and dress level at most one step apart. A white blouse is no longer a "duplicate" of a white T-shirt.
- **New "skip" example in the sample shop:** a black T-shirt photographed on a hanger in front of a wardrobe (background kept, like a phone photo), which duplicates the black T-shirt in the sample closet.

### 8 December 2026, commit a73b45b (09:36 UTC)
- **7 more pre-made looks** (7 credits) for the suggestions the corrected catalogue now makes and for the new shop items. One of them, the white blouse, came out as a white skirt: kept and marked as the third real misplacement. These 7 were made after the placement margin and the colour limit were fixed, so they are a small held-out check: placement 7/7 judged right (the misplacement flagged), colour 6/6 passed.
- **The engine handled a garment photo with its background** (the black T-shirt on a hanger in front of a wardrobe).
- **Output licence note.** Clothsy AI's published API docs and privacy policy (checked that day) don't claim rights in results and we found no separate terms; `public/samples/ATTRIBUTION.md` now says the pre-made looks are CC BY-SA "as far as we hold rights in them", because of the source photos' share-alike terms.
- README: measured tables updated (45 steps, colour check, colour reading on photos with backgrounds), 40 tests.

### 8 December 2026, commit 4a39771 (10:26 UTC)
- **Demo video** recorded from the live site with the scripts in `video/` (`record.py` drives the app in a phone-sized frame and logs every `/api` call; `remux.py` adds narration and subtitles). Two takes, one live try-on each (2 credits); the second take is used, uncut.
- README: note on how the project was built (AI coding assistant, every result image checked by eye, synthetic narration).
- `tools/`: wording of the measurement notes (judged "by eye", not by a separate person).

### 8 December 2026, 10:28-10:45 UTC
- **Retry experiment** (`tools/retry_eval.py`, 8 credits, images in `tools/retry-results/`, write-up `tools/retry-data.md`): the three misplaced tops re-run with a title that spells out the garment kind, with the photo padded onto a larger canvas, with the top put on first, and on another model. 0 of 9 retries (counting the earlier re-roll) fixed it.
- **"New photo of this piece"** replaces "Retry this step" as the main action on a flagged step; retrying the same photo stays as a small link with its cost. A flagged piece is remembered (`engineMiss`): "!" on its closet tile, a warning and "Try anyway" before its next paid try-on. "Replace photo" in the edit sheet; a replaced photo gets a new revision in the cache key (`stepRef`) so only looks with that piece are made again. 2 new chain tests (42).
- Placement check run on the 8 new misplacements: 7 flagged; the miss is documented (a grey band at the hips under the model's own tee also passes the colour check).
- README/description: texture is not checked (the corduroy blazer loses its wales in all 5 results).
- Today: rain chip next to the occasion switch, a shorter outfit collage, a "Rain: the jacket goes on top" reason; header pill now says "N free try-ons left".
- Demo video re-recorded (1 credit) so it shows "New photo of this piece"; the live try-on is now the corduroy blazer over two pre-made layers (Work).

### 8 December 2026, 11:00-11:15 UTC
- Tried our own advice on the cobalt blouse: a second museum photo of the same blouse (1 credit) also came out wrong (a white skirt). The app's wording now says a different photo *might* help instead of promising it; `tools/retry-data.md` updated (placement check 8/9 on the new misplacements).

