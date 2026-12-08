// Chained try-on (src/lib/chain.js) with an in-memory IndexedDB and a fake /api server.
import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";

globalThis.location = { origin: "https://closet-mirror.test" };

// ---- fake /api ----
const api = { starts: [], uploads: 0, script: [], looks: {} };
let tryonN = 0;
const ok = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", ...headers } });
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.endsWith("/samples/looks.json")) return ok(api.looks);
  if (u.includes("/samples/looks/")) return new Response(new Blob(["img"]));
  if (u === "/api/images") { api.uploads++; return ok({ id: `img_up${api.uploads}`, expiresAt: new Date(Date.now() + 864e5).toISOString() }, 201); }
  if (u === "/api/tryons") {
    const body = JSON.parse(init.body);
    const next = api.script.shift();
    if (next) return next(body);
    api.starts.push(body);
    return ok({ id: `tryon-${++tryonN}`, status: "pending" }, 202);
  }
  const m = u.match(/^\/api\/tryons\/(.+)$/);
  if (m) {
    if (api.failNext) { api.failNext = false; return ok({ id: m[1], status: "failed", message: "Engine failed" }); }
    return ok({ id: m[1], status: "success", resultUrl: `https://api.clothsyai.fabricvton.com/i/${m[1]}` });
  }
  if (u.startsWith("/api/result")) return new Response(new Blob([u]), { status: 200 });
  throw new Error("unexpected fetch " + u);
};

const { runChain, costOf } = await import("../src/lib/chain.js");

const item = (id, category) => ({ id, title: id, category, blob: new Blob([id]), color: { rgb: [0, 0, 0] } });
const jeans = item("jeans", "bottom"), tee = item("tee", "top"), knit = item("knit", "top"), coat = item("coat", "outer");
const person = { key: "me-test01", blob: new Blob(["me"]), consent: true, consentAt: "2026-12-08T05:00:00Z" };
const reset = () => { api.starts = []; api.uploads = 0; api.script = []; };

test("an outfit is layered bottom -> top -> jacket, each result feeding the next step", async () => {
  reset();
  const res = await runChain({ person, items: [coat, tee, jeans] });
  assert.deepEqual(res.order.map((x) => x.id), ["jeans", "tee", "coat"]);
  assert.equal(api.starts.length, 3);
  assert.ok(api.starts[0].person.imageId, "first step uses the uploaded photo");
  assert.equal(api.starts[1].person.url, "https://api.clothsyai.fabricvton.com/i/tryon-1", "step 2 is dressed on step 1's result");
  assert.equal(api.starts[2].person.url, "https://api.clothsyai.fabricvton.com/i/tryon-2");
  assert.equal(api.starts[0].consent, true);
  assert.equal(api.starts[0].consentRecord.photo, "me-test01");
  // photo + 3 garments uploaded once, in parallel, before the first try-on
  assert.equal(api.uploads, 4);
});

test("the same outfit again costs nothing; a sibling outfit only pays for the new piece", async () => {
  reset();
  assert.equal(await costOf(person, [jeans, tee, coat]), 0);
  await runChain({ person, items: [jeans, tee, coat] });
  assert.equal(api.starts.length, 0);

  assert.equal(await costOf(person, [jeans, knit]), 1);
  await runChain({ person, items: [jeans, knit] });
  assert.equal(api.starts.length, 1, "the jeans step is shared");
  assert.equal(api.starts[0].garment.imageId !== undefined, true);
});

test("idempotency keys are stable per step, so a retried request can't be charged twice", async () => {
  reset();
  // First start gets a 503 then succeeds: the retry must reuse the same key.
  api.script.push(() => ok({ error: "busy", code: "UNAVAILABLE" }, 503, { "Retry-After": "0" }));
  const sent = [];
  api.script.push((body) => { sent.push(body.idempotencyKey); api.starts.push(body); return ok({ id: "tryon-r1", status: "pending" }, 202); });
  await runChain({ person, items: [item("skirt", "bottom")] });
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^cm-[0-9a-f]{24}-0$/);
});

test("a failed try-on gets a fresh key next time (failed ones are refunded by Clothsy)", async () => {
  reset();
  api.failNext = true;
  await assert.rejects(runChain({ person, items: [item("shorts", "bottom")] }), (e) => e.code === "TRYON_FAILED");
  await runChain({ person, items: [item("shorts", "bottom")] });
  assert.equal(api.starts.length, 2);
  assert.notEqual(api.starts[0].idempotencyKey, api.starts[1].idempotencyKey);
  assert.match(api.starts[1].idempotencyKey, /-1$/);
});

test("if Clothsy can't fetch the previous result URL, the step falls back to uploading it", async () => {
  reset();
  await runChain({ person, items: [item("chinos", "bottom")] });
  api.script.push(() => ok({ error: "Could not download", code: "IMAGE_DOWNLOAD_FAILED" }, 400));
  const uploadsBefore = api.uploads;
  await runChain({ person, items: [item("chinos", "bottom"), item("polo", "top")] });
  const last = api.starts[api.starts.length - 1];
  assert.ok(last.person.imageId, "second attempt sends an uploaded image id instead of the URL");
  assert.ok(api.uploads > uploadsBefore);
});

test("pre-made sample looks are used instead of a paid try-on", async () => {
  reset();
  const sample = { key: "sample-x", blob: new Blob(["s"]), consent: true, consentAt: "2026-12-05T00:00:00Z" };
  api.looks = { "sample-x|jeans": { file: "/samples/looks/a.jpg", ms: 1000 } };
  // looks.json is fetched once per page load; this test file already loaded it, so check costOf's view
  // through a fresh module instance.
  const fresh = await import("../src/lib/chain.js?fresh");
  assert.equal(await fresh.costOf(sample, [jeans]), 0);
  assert.equal(await fresh.costOf(sample, [jeans, tee]), 1);
});

test("a pre-made sample marked misplaced is flagged; Retry runs it live, Looks fine keeps it", async () => {
  reset();
  const sample = { key: "sample-y", blob: new Blob(["s"]), consent: true, consentAt: "2026-12-05T00:00:00Z" };
  api.looks = { "sample-y|jeans": { file: "/samples/looks/b.jpg", ms: 1000, placement: { ok: false, why: "This top seems to have landed on the lower body." } } };
  const m = await import("../src/lib/chain.js?flagged");
  await assert.rejects(m.runChain({ person: sample, items: [jeans] }), (e) => e.code === "PLACEMENT" && e.cacheKey === "sample-y|jeans");
  assert.equal(api.starts.length, 0);
  await m.retryStep("sample-y|jeans");
  assert.equal(await m.costOf(sample, [jeans]), 1);
  await m.runChain({ person: sample, items: [jeans] });
  assert.equal(api.starts.length, 1, "retry ran live");
});

test("a misplaced piece is remembered (the app then asks for a new photo); Looks fine forgets it", async () => {
  reset();
  const sample = { key: "sample-z", blob: new Blob(["s"]), consent: true, consentAt: "2026-12-05T00:00:00Z" };
  const blouse = item("blouse", "top");
  api.looks = { "sample-z|blouse": { file: "/samples/looks/c.jpg", ms: 1000, placement: { ok: false, why: "This top seems to have landed on the lower body." } } };
  const m = await import("../src/lib/chain.js?miss");
  await assert.rejects(m.runChain({ person: sample, items: [blouse] }), (e) => e.code === "PLACEMENT");
  assert.equal(blouse.engineMiss.step, "sample-z|blouse");
  await m.acceptStep("sample-z|blouse", blouse);
  assert.equal(blouse.engineMiss, undefined);
});

test("a replaced garment photo gets a new cache key, so the old result isn't reused", async () => {
  reset();
  const shirt = item("shirt", "top");
  await runChain({ person, items: [jeans, shirt] });
  assert.equal(await costOf(person, [jeans, shirt]), 0);
  const replaced = { ...shirt, rev: "abc123", blob: new Blob(["new photo"]) };
  assert.equal(await costOf(person, [jeans, replaced]), 1, "only the shirt step runs again");
});
