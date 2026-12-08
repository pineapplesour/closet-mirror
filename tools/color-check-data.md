# Colour check - measured data (8 December 2026, during the submission period)

The check (`src/lib/colorcheck.js`, run in the browser after every try-on step by `src/lib/chain.js`) compares
a 48x64 copy of the photo before and after one garment. Inside the person's box (same detection as the
placement check) it keeps the pixels that changed clearly (Lab difference > 18) in the band where the
garment belongs, groups them into three colour clusters, and compares the cluster closest to the garment's
colour (among clusters covering at least a quarter of the change) with the garment. Lightness counts half
(a worn garment has folds and shadows a flat product shot doesn't). Above 15 the step shows
"colour came out different" with both swatches. It never blocks: the user looks at the photo and decides.

## What it compares against: the garment photo, not its name

The first version compared the result with the colour in the sample catalogue. That flagged 12 of 36 real
results. Looking at each one showed the engine had drawn the garment exactly as in its photo every time;
the catalogue names were wrong. They had been typed by hand from the product titles, and several photos
don't look like their titles: the "olive" jacket is grey-brown, the "periwinkle" dress is indigo, the
"brown" blazer is nearly black. So the check now compares against `photoRgb`, the colour the app reads
from the garment photo (the same `dominantColor` reading every upload gets), and four catalogue entries
were corrected:

| Garment | Catalogue colour until 8 Dec | Read from the photo | Difference | Catalogue colour now |
| --- | --- | --- | ---: | --- |
| White crew-neck cotton T-shirt | white #f4f4f0 | light grey #c6cbc8 | 7.7 | unchanged |
| Black crew-neck T-shirt | black #18181a | black #1f1f1f | 2.3 | unchanged |
| Light blue button-up shirt | sky blue #96bee6 | light grey #b7becb | 17.3 | unchanged |
| Forest green ribbed turtleneck sweater | forest green #285537 | charcoal #1d342b | 16.6 | unchanged |
| Oatmeal knit turtleneck sweater → Heather khaki knit turtleneck sweater | beige #d2bea0 | grey #7e7565 | 16.2 | **grey #7f7665** |
| Mid-blue straight-leg jeans | denim #4b648c | denim #43576f | 9.8 | unchanged |
| Black wool trousers | black #18181a | black #0d0d0d | 2.8 | unchanged |
| Cobalt blue knee-length A-line skirt | cobalt #2850b4 | cobalt #112d83 | 9.8 | unchanged |
| Denim A-line midi skirt | denim #4b648c | charcoal #2c4961 | 11.1 | unchanged |
| Acid-wash cropped denim jacket | light denim #8ca5c3 | grey #858a8c | 17.2 | unchanged |
| Olive cotton chore jacket → Taupe cotton chore jacket | olive #5f6437 | charcoal #584c43 | 22.2 | **charcoal #584c43** |
| Dark brown corduroy blazer | brown #6e4b32 | black #0c0908 | 28.1 | **black #34241c** |
| Navy short-sleeve shirt dress | navy #1e284b | navy #1a2c4e | 2.8 | unchanged |
| Grey wool shift dress | grey #8c8e92 | charcoal #5e5e5e | 9.8 | unchanged |
| Navy straight-leg trousers | navy #1e284b | black #121217 | 21.8 | unchanged |
| Beige single-breasted trench coat | beige #d2bea0 | khaki #9d8b6c | 9.7 | unchanged |
| Periwinkle sleeveless tie-waist dress → Indigo sleeveless tie-waist dress | lavender #b4a5d2 | navy #373a65 | 22.9 | **navy #373b65** |
| White short-sleeve camp-collar blouse | white #ecebe4 | light grey #bec1be | 8.0 | unchanged |
| Sage green short-sleeve knit top | sage #92967a | olive #65634c | 10.3 | unchanged |
| Cobalt blue short-sleeve blouse | cobalt #2850b4 | cobalt #173b8b | 10.9 | unchanged |

The navy trousers stay "navy": the photo is a very dark navy that the colour reader rounds to black, and
to the eye they are navy. Their photo colour is still what the colour check uses.

How the numbers below were made: `tools/color_pairs.py` turns every pre-made sample step into a
before/after pair; `tools/color-eval.mjs` runs the app's own JavaScript on them. "Same colour (by eye)?"
is our judgement after looking at each result next to its garment photo (all 42 kept the colour;
the three steps where the engine put a top on the legs are left out, the placement check already flags
them). Because no real result changed colour, the script also recolours the changed pixels of every real
result (hue turned 45, 90 and 180 degrees in Lab; for near-neutral garments, lightness moved 35 and a tint
added) to see whether a recolour would be caught. The limit (15) was chosen on these same 36 results:
well above the largest real difference (9.0), low enough to catch every 90-degree recolour.
That is the honest weak spot: the limit is tuned on the data it is measured on, and there is no real
recoloured result in the set yet.

```
python3 tools/color_pairs.py | node tools/color-eval.mjs
```

Six of these results (the pre-made looks added on 8 December after the limit was fixed at 15) are new
to the check: all six kept their colour and passed, including the T-shirt photographed in front of a
wardrobe.

| Step (person · garments so far) | Garment photo colour | Closest worn colour found | Difference | Same colour (by eye)? | Check |
| --- | --- | --- | ---: | --- | --- |
| sample-ava · s-bottom-black-trousers | black #0d0d0d | black #1b1b1a | 3 | yes | same |
| sample-ava · s-bottom-black-trousers+s-top-lightblue-shirt | light grey #b7becb | light denim #a8adbc | 3.3 | yes | same |
| sample-ava · s-bottom-black-trousers+s-top-lightblue-shirt+s-outer-acidwash-denim-jacket | grey #858a8c | grey #8f9497 | 2 | yes | same |
| sample-ava · s-bottom-black-trousers+s-top-lightblue-shirt+s-outer-olive-jacket | charcoal #584c43 | charcoal #655751 | 3.3 | yes | same |
| sample-ava · s-bottom-black-trousers+s-top-oatmeal-sweater | grey #7e7565 | khaki #8e836f | 3.4 | yes | same |
| sample-ava · s-bottom-blue-jeans | denim #43576f | denim #435368 | 2.6 | yes | same |
| sample-ava · s-bottom-cobalt-skirt | cobalt #112d83 | cobalt #18338c | 1.9 | yes | same |
| sample-ava · s-bottom-cobalt-skirt+s-top-black-tshirt | black #1f1f1f | black #201c1e | 2.3 | yes | same |
| sample-ava · s-bottom-cobalt-skirt+s-top-black-tshirt+s-outer-acidwash-denim-jacket | grey #858a8c | grey #90959b | 3.3 | yes | same |
| sample-ava · s-bottom-cobalt-skirt+s-top-black-tshirt+s-outer-olive-jacket | charcoal #584c43 | charcoal #584841 | 2.1 | yes | same |
| sample-ava · s-bottom-cobalt-skirt+s-top-oatmeal-sweater | grey #7e7565 | khaki #8c7f6b | 3.4 | yes | same |
| sample-ava · s-bottom-cobalt-skirt+s-top-oatmeal-sweater+s-outer-brown-corduroy-blazer | black #0c0908 | black #191310 | 3 | yes | same |
| sample-ava · s-bottom-denim-skirt | charcoal #2c4961 | charcoal #344555 | 6.1 | yes | same |
| sample-ava · s-bottom-denim-skirt+s-top-black-tee-trim | charcoal #655a5b | charcoal #4e4242 | 5.2 | yes | same |
| sample-ava · s-bottom-denim-skirt+s-top-black-tshirt | black #1f1f1f | black #1b1a1a | 1.2 | yes | same |
| sample-ava · s-bottom-denim-skirt+s-top-black-tshirt+s-outer-acidwash-denim-jacket | grey #858a8c | grey #7c8385 | 1.6 | yes | same |
| sample-ava · s-bottom-denim-skirt+s-top-black-tshirt+s-outer-olive-jacket | charcoal #584c43 | charcoal #605147 | 1.9 | yes | same |
| sample-ava · s-bottom-denim-skirt+s-top-lightblue-shirt | light grey #b7becb | light grey #bec4d4 | 2.1 | yes | same |
| sample-ava · s-bottom-denim-skirt+s-top-lightblue-shirt+s-outer-olive-jacket | charcoal #584c43 | charcoal #5d4d45 | 2.1 | yes | same |
| sample-ava · s-bottom-denim-skirt+s-top-oatmeal-sweater | grey #7e7565 | grey #7f7460 | 2.8 | yes | same |
| sample-ava · s-bottom-navy-trousers | black #121217 | black #232226 | 3.9 | yes | same |
| sample-ava · s-bottom-navy-trousers+s-top-lightblue-shirt | light grey #b7becb | light grey #b5baca | 2.3 | yes | same |
| sample-ava · s-dress-navy-shirtdress | navy #1a2c4e | navy #27365c | 3 | yes | same |
| sample-ava · s-dress-navy-shirtdress+s-outer-beige-trench | khaki #9d8b6c | brown #896f51 | 6.5 | yes | same |
| sample-ava · s-dress-periwinkle-sleeveless | navy #373a65 | navy #393c66 | 0.6 | yes | same |
| sample-ava · s-dress-periwinkle-sleeveless+s-outer-acidwash-denim-jacket | grey #858a8c | grey #828385 | 1.9 | yes | same |
| sample-ava · s-dress-periwinkle-sleeveless+s-outer-brown-corduroy-blazer | black #0c0908 | black #160e0b | 2.7 | yes | same |
| sample-dev · s-bottom-black-trousers | black #0d0d0d | black #15110e | 2.7 | yes | same |
| sample-dev · s-bottom-black-trousers+s-top-lightblue-shirt | light grey #b7becb | light grey #bcc4d4 | 2 | yes | same |
| sample-dev · s-bottom-blue-jeans | denim #43576f | charcoal #3f4c5d | 5.1 | yes | same |
| sample-dev · s-bottom-blue-jeans+s-top-white-tshirt | light grey #c6cbc8 | light grey #d5cdcc | 5.3 | yes | same |
| sample-dev · s-bottom-blue-jeans+s-top-white-tshirt+s-outer-brown-corduroy-blazer | black #0c0908 | black #0d0904 | 1.4 | yes | same |
| sample-marisol · s-bottom-blue-jeans | denim #43576f | denim #475b6f | 2.5 | yes | same |
| sample-marisol · s-bottom-blue-jeans+s-top-white-tshirt | light grey #c6cbc8 | white #fafafb | 9 | yes | same |
| sample-marisol · s-bottom-blue-jeans+s-top-white-tshirt+s-outer-olive-jacket | charcoal #584c43 | brown #68564d | 3.6 | yes | same |
| sample-marisol · s-dress-grey-shift | charcoal #5e5e5e | charcoal #4d4c4d | 3.7 | yes | same |
| sample-marisol · s-dress-grey-shift+s-outer-brown-corduroy-blazer | black #0c0908 | black #170d0b | 3.4 | yes | same |
| sample-nia · s-bottom-black-trousers | black #0d0d0d | black #171516 | 2 | yes | same |
| sample-nia · s-bottom-black-trousers+s-top-lightblue-shirt | light grey #b7becb | light grey #c8d2e6 | 5.1 | yes | same |
| sample-nia · s-bottom-black-trousers+s-top-lightblue-shirt+s-outer-brown-corduroy-blazer | black #0c0908 | black #0e0a0b | 0.7 | yes | same |
| sample-nia · s-bottom-cobalt-skirt | cobalt #112d83 | purple #09206e | 5 | yes | same |
| sample-nia · s-bottom-cobalt-skirt+s-top-black-tshirt | black #1f1f1f | black #18161b | 4.4 | yes | same |

Limit 15. Real results: 42/42 verdicts agree with the by-eye judgement (0 false alarms, 0 missed); 0 changed too little to tell.
Simulated recolours caught (hue turned; neutrals get lightness +-35 and a tint instead): 45° 37/42, 90° 42/42, 180° 42/42.
Largest difference on a real result: 9
