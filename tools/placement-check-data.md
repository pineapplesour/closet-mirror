# Placement check - measured data

`bodyBandChange` (src/lib/image.js) compares a 48x64 greyscale copy of the photo before and after a layer:
mean absolute change in rows 10-30 (torso) and rows 34-58 (legs). `placementVerdict` (src/lib/planner.js)
flags a top/jacket that changed the legs more than the torso, trousers/skirts that changed the torso more
than the legs, and layers that changed almost nothing.

Real Clothsy AI results, sample model, 5 December 2026 (numbers from the same computation in Python):

| Garment added | Torso change | Legs change | Correct placement? | Verdict |
| --- | ---: | ---: | --- | --- |
| Mid-blue jeans | 2.6 | 13.2 | yes | pass |
| Denim midi skirt | 3.0 | 13.0 | yes | pass |
| Cobalt A-line skirt | 3.6 | 21.8 | yes | pass |
| Oatmeal turtleneck (over denim skirt) | 13.7 | 0.7 | yes | pass |
| Oatmeal turtleneck (over cobalt skirt) | 13.9 | 0.7 | yes | pass |
| Black T-shirt (over cobalt skirt) | 22.4 | 0.7 | yes | pass |
| Black T-shirt (over denim skirt) | 23.9 | 0.6 | yes | pass |
| Acid-wash denim jacket | 20.2 | 1.0 | yes | pass |
| Olive chore jacket | 11.1 | 0.7 | yes | pass |
| Forest-green turtleneck (on original photo) | 30.2 | 0.6 | yes | pass |
| White blouse on a dark dress form (on original photo) | 3.8 | 9.4 | **no - rendered as a skirt** | **flagged** |

A second misplacement (a sage short-sleeve knit rendered as a long skirt over the denim skirt) was seen
during the same session; its image was discarded before measurement, so it is not in the table.
11 results is a small sample: the check is a guard against an obvious failure mode, not a quality score.
