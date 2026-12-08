# Closet Mirror

**Wear what you own. Try on only what you're missing.**

Closet Mirror is a mobile web app for the *Styling & Wardrobe* track of HackTheFashion Global'26.
It plans outfits from the clothes you already own, tells you whether a new piece is actually worth
buying, and shows any outfit on you with the [Clothsy AI try-on API](https://clothsyai.fabricvton.com/docs/api/) -
layered garment by garment, so you see a whole look, not one item at a time.

- Live demo: https://closet-mirror.pages.dev (free, no login; open it on a phone or a narrow browser window)
- Demo video: _added at submission_

## The problem

Most people wear a small share of their wardrobe and still buy clothes that don't go with anything
they own. Virtual try-on usually lives on a single product page: it shows one new item on you, in
isolation. It can't answer the two questions that matter when you're standing in front of your
closet or a checkout button:

1. *What should I wear today, from what I already have?*
2. *Will this new piece actually work with my clothes, or is it another orphan?*

## What it does

| Tab | What happens |
| --- | --- |
| **Today** | Ranks outfits from your closet for today's weather (Open-Meteo, or a slider), the occasion (casual / work / evening), colour harmony and rotation (pieces you haven't worn lately rise, pieces worn yesterday rest). Every suggestion says *why*. |
| **Closet** | Add clothes with your phone camera. The main colour is read from the photo (background removed, k-means in CIELAB) and named. A gap finder tells you which single neutral piece would add the most outfits. |
| **Buy?** | Upload a product photo (or pick one from the sample shop). Closet Mirror counts how many good outfits it adds, which of your pieces it pairs with, flags near-duplicates you already own, and works out cost per outfit. Then one tap tries it on **with your own clothes**. |
| **Looks** | Every try-on is saved on the device. Compare a look with your photo or another look with a drag slider, and log what you wore. |
| **Me** | Your photo with an explicit adult-consent step, or a sample model. Shows remaining demo credits. One tap deletes everything. |

## How it uses the Clothsy AI try-on API

The API dresses a person in **one** garment per call. Closet Mirror turns that into whole outfits:

```
your photo --(trousers)--> look 1 --(shirt)--> look 2 --(coat)--> look 3
```

1. **Upload once.** The shopper photo is re-encoded to JPEG in the browser (drops GPS/EXIF, caps at 1600 px)
   and sent to `POST /images`. The `img_…` id is reused for every garment for 24 hours. Garment photos are
   uploaded the same way. Uploads are free.
2. **Layer.** Garments are applied bottom → top → outerwear. Each step calls `POST /tryons` and the
   finished `resultUrl` becomes the next step's `personImageUrl`. If the API can't fetch that URL,
   the app falls back to uploading the saved bytes and passing an image id.
3. **Poll with care.** `GET /tryons/{id}` every 2.5 s, give up after ~3 minutes, show per-step progress and latency.
4. **Never pay twice.** Every step is cached by *(person, garments so far)*. "Trousers + white tee" and
   "trousers + navy knit" share the paid trousers step. Each step has a deterministic Idempotency-Key,
   so retries and double taps return the same try-on; a failed step gets a fresh key on the next attempt.
5. **Retry the right errors.** 429/500/502/503 and network errors are retried with the same key and
   backoff (honouring `Retry-After`); 4xx errors become plain-language messages
   (e.g. `PERSON_PHOTO_REJECTED` → "use a clear full-length photo of one adult").
6. **Keep the AI label.** Results are stored byte-for-byte in IndexedDB (fetched through a tiny proxy),
   so the XMP *made with AI* label inside each file survives, and every result is captioned
   "AI-generated try-on" on screen and in alt text.
7. **Placement check.** After every step the app compares the photo before and after. It first finds the
   person's bounding box (pixels that stand out from the background colour), then measures the change in a
   torso band (18-50 % of the person's height) and a legs band (52-92 %) - `src/lib/placement.js`, rules in
   `placementVerdict` in `src/lib/planner.js`. A top that changed the legs, or trousers that changed the torso,
   is flagged with *Retry this step* / *Looks fine* instead of being layered over silently.
8. **Key stays on the server.** The browser talks only to `/api/*` (a Cloudflare Pages Function). The key
   is a server secret. Credits are split into two pools (`functions/_lib/server.js`): public visitors get
   4 live try-ons each and 8 in total per day, and stop once the account is down to 40 credits; holders of
   the judge code (`X-Judge-Code`, set from `?judge=` in the test link or on the Me tab) can use that reserve.
   Without a key the server answers 503; the simulated API only runs when `MOCK=1`.

## Try-on latency and accuracy (measured)

All numbers are from real Clothsy AI results made while building this (sample model, sample closet).

| What | Result |
| --- | --- |
| Time per layer, start to finished image (38 steps, includes 2.5 s polling) | median 18.4 s, fastest 9.4 s, 90th percentile 27.4 s, slowest 36.4 s |
| A 3-piece outfit, first time | about 55 s (three layers in sequence); every photo is uploaded in parallel before the first layer |
| Same outfit again, or another outfit sharing the same first layers | instant for the shared layers (cached), no credit |
| Placement check on 38 real results (4 sample models) | 36 placed right, all passed; 2 misplacements (a cobalt blouse and a sage knit rendered as skirts), both flagged. Same on simulated wide and off-centre framings, where the old fixed-row check got 34/38 and 30/38. The 1.5x margin was tuned on this set - see [tools/placement-check-data.md](tools/placement-check-data.md) |

What we learned about inputs: garments photographed on a dark dress form were sometimes read as the wrong
type of garment. Cutting the garment out onto white fixed most of them, but two short-sleeve tops still came
back as skirts, even after a re-run. Those two are kept in the sample shop on purpose, flagged, so you can
see the placement check without spending a credit.

## Architecture

```
browser (vanilla JS, IndexedDB)                Cloudflare Pages Function              Clothsy AI
 src/lib/planner.js  outfit scoring, buy/skip   functions/api/[[path]].js              /images
 src/lib/color.js    colour extraction + naming   - holds CLOTHSY_API_KEY               /tryons
 src/lib/chain.js    layered try-on + cache       functions/_lib/server.js               /tryons/{id}
 src/lib/placement.js placement check maths         - consent record check                /account
 src/lib/api.js      retries, polling             - public + judge credit pools (KV)
                                                  - result image proxy
```

No framework, no tracking, no accounts. Closet photos, your photo, looks and wear history never leave
the device except when you start a try-on.

## Run it locally

Requirements: Node.js 18+.

```bash
npm install
npm test                      # colour, outfit logic, buy threshold, placement check, layered chain, server
npm run pages:dev             # builds and serves on http://localhost:8788 with a simulated API (no key needed)
```

To use the real API locally, put your key in `.dev.vars` (never commit it):

```
CLOTHSY_API_KEY=clothsy_live_...
```

and run `npx vite build && npx wrangler pages dev dist --kv BUDGET`.

### Deploy to Cloudflare Pages

```bash
npx wrangler kv namespace create closet-mirror-budget   # put the id in wrangler.toml
npx wrangler pages project create closet-mirror
npx wrangler pages secret put CLOTHSY_API_KEY --project-name closet-mirror
npm run deploy
```

### Pre-made sample looks

`tools/precompute.py` runs the same layered try-on for the sample models and sample closet and writes
`public/samples/looks/` + `looks.json`. There are 38 pre-made steps: on Ava, Today's top suggestions for a
mild casual day and a rainy work day plus the best look for every sample-shop item; on Marisol, Nia and Dev,
two outfits each, up to three layers. Other combinations run live (see the credit pools above).

## Tests

`npm test` runs 30+ Node tests with no network and no key:

| File | Covers |
| --- | --- |
| `test/planner.test.js` | colour naming and harmony, outfit ranking, buy analysis and its closet-relative threshold, gap finder |
| `test/chain.test.js` | layered try-on against an in-memory IndexedDB and a fake API: layer order, results fed forward, shared paid steps, stable idempotency keys across a 503 retry, a fresh key after a failed try-on, upload fallback after `IMAGE_DOWNLOAD_FAILED`, pre-made sample looks |
| `test/server.test.js` | consent record required, malformed idempotency keys, a retried click counted once, per-visitor and daily caps, judge reserve, hard floor, `Retry-After` pass-through, result-proxy allow-list |
| `test/placement.test.js` | person box, torso/legs verdicts for full-frame, off-centre and wide shots |

## Responsible use

- A try-on needs an explicit confirmation that the photo shows the user or an adult who agreed. The browser
  sends that confirmation with each request (time of consent + an id derived from the photo), and the server
  rejects requests without that record. It cannot check who is in the photo: age is self-declared; the API also rejects photos that don't show one adult.
- The four sample models (Ava, Marisol, Nia, Dev) are **AI-generated people (FLUX.1-schnell, Apache-2.0); they are not real individuals.**
- Every result is labelled as AI-generated, with a note that real fit, colour and drape may differ.
- Sample garment photos and their licences are listed in `public/samples/ATTRIBUTION.md`. The pre-made
  sample looks in `public/samples/looks/` are adaptations of those photos and are shared under CC BY-SA 4.0.

## Built during the hackathon

Closet Mirror was started on 5 December 2026, after registration for HackTheFashion Global'26 opened and
before the submission period began (8 December, 09:00 UTC). A first working version, and the 8 December
morning changes, existed before that time; what changed after that date is listed in [CHANGELOG.md](CHANGELOG.md) and visible in the
commit history. Built by a student at Yonsei University.

## Licence

MIT, see [LICENSE](LICENSE). Sample images keep their own licences.
