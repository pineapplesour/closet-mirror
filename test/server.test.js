// Server logic (functions/_lib/server.js) against a fake KV store and a fake Clothsy client.
import test from "node:test";
import assert from "node:assert/strict";
import { handle, isJudge, pickImage, LIMITS } from "../functions/_lib/server.js";
import { ClothsyError } from "../functions/_lib/clothsy.js";

function fakeKV() {
  const m = new Map();
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => void m.set(k, v) };
}
function fakeClient(credits = 100) {
  const c = {
    credits, started: [],
    account: async () => ({ credits: c.credits }),
    uploadImage: async () => ({ id: "img_x", expiresAt: "2099-01-01T00:00:00Z" }),
    createTryOn: async (payload, key) => {
      if (c.fail) throw c.fail;
      c.started.push({ payload, key });
      return { id: "t-" + c.started.length, status: "pending" };
    },
    getTryOn: async (id) => ({ id, status: "success", resultUrl: "https://api.clothsyai.fabricvton.com/i/x" }),
  };
  return c;
}
const body = (over = {}) => ({
  person: { imageId: "img_person" }, garment: { url: "https://example.com/g.jpg" }, title: "Jeans",
  consent: true, consentRecord: { at: "2026-12-08T05:00:00Z", photo: "me-0123456789abcdef" },
  idempotencyKey: "cm-abcdef123456-0", ...over,
});
function req(path, { method = "GET", json, ip = "1.2.3.4", judgeCode } = {}) {
  const headers = { "CF-Connecting-IP": ip };
  if (json) headers["Content-Type"] = "application/json";
  if (judgeCode) headers["X-Judge-Code"] = judgeCode;
  return new Request("https://closet-mirror.test/api" + path, { method, headers, body: json ? JSON.stringify(json) : undefined });
}
async function call(env, client, path, opts) {
  const r = await handle({ request: req(path, opts), env, path: path.split("?")[0], client });
  return { status: r.status, data: await r.json(), headers: r.headers };
}

test("try-on without a consent record is refused and nothing is sent to Clothsy", async () => {
  const env = { BUDGET: fakeKV() }, client = fakeClient();
  for (const b of [body({ consent: false }), body({ consentRecord: {} }), body({ consentRecord: { at: "yesterday", photo: "me-0123456789" } })]) {
    const r = await call(env, client, "/tryons", { method: "POST", json: b });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, "CONSENT_REQUIRED");
  }
  assert.equal(client.started.length, 0);
});

test("missing or malformed idempotency key is refused", async () => {
  const env = { BUDGET: fakeKV() }, client = fakeClient();
  const r = await call(env, client, "/tryons", { method: "POST", json: body({ idempotencyKey: "short" }) });
  assert.equal(r.data.code, "MISSING_IDEMPOTENCY_KEY");
  assert.equal(client.started.length, 0);
});

test("only Clothsy image ids or https URLs are passed on", () => {
  assert.deepEqual(pickImage({ imageId: "img_1" }, "person"), { personImageId: "img_1" });
  assert.deepEqual(pickImage({ url: "https://a.b/c.jpg" }, "garment"), { garmentImageUrl: "https://a.b/c.jpg" });
  assert.equal(pickImage({ url: "http://a.b/c.jpg" }, "garment"), null);
  assert.equal(pickImage({ imageId: "abc" }, "person"), null);
});

test("a retried click (same idempotency key) is counted once", async () => {
  const env = { BUDGET: fakeKV() }, client = fakeClient();
  for (let i = 0; i < 3; i++) {
    const r = await call(env, client, "/tryons", { method: "POST", json: body() });
    assert.equal(r.status, 202);
  }
  // Clothsy sees the same key each time (it returns the original try-on, no second charge) ...
  assert.ok(client.started.every((s) => s.key === "cm-abcdef123456-0"));
  // ... and our own per-visitor counter moved by one.
  const s = await call(env, client, "/status");
  assert.equal(s.data.visitorLeft, LIMITS.PUBLIC_PER_VISITOR - 1);
});

test("public visitors are capped per visitor and per day", async () => {
  const env = { BUDGET: fakeKV() }, client = fakeClient();
  let n = 0;
  for (let i = 0; i < LIMITS.PUBLIC_PER_VISITOR; i++) {
    const r = await call(env, client, "/tryons", { method: "POST", json: body({ idempotencyKey: `key-visitor-${i}` }) });
    assert.equal(r.status, 202); n++;
  }
  const over = await call(env, client, "/tryons", { method: "POST", json: body({ idempotencyKey: "key-visitor-x" }) });
  assert.equal(over.status, 429);
  assert.equal(over.data.code, "DEMO_LIMIT");
  // A second visitor can still go until the shared daily total is reached.
  for (let i = 0; n < LIMITS.PUBLIC_PER_DAY; i++, n++) {
    const r = await call(env, client, "/tryons", { method: "POST", ip: `9.9.9.${i}`, json: body({ idempotencyKey: `key-other-${i}` }) });
    assert.equal(r.status, 202);
  }
  const day = await call(env, client, "/tryons", { method: "POST", ip: "8.8.8.8", json: body({ idempotencyKey: "key-day-x" }) });
  assert.equal(day.status, 429);
});

test("public try-ons stop at the judge reserve; judges can still use it", async () => {
  const env = { BUDGET: fakeKV(), JUDGE_CODE: "judge-code-123" }, client = fakeClient(LIMITS.JUDGE_RESERVE);
  const pub = await call(env, client, "/tryons", { method: "POST", json: body() });
  assert.equal(pub.status, 402);
  assert.equal(pub.data.code, "DEMO_CREDITS_LOW");
  const st = await call(env, client, "/status");
  assert.equal(st.data.visitorLeft, 0);
  assert.equal(st.data.judge, false);

  const j = await call(env, client, "/tryons", { method: "POST", judgeCode: "judge-code-123", json: body({ idempotencyKey: "key-judge-1" }) });
  assert.equal(j.status, 202);
  const js = await call(env, client, "/status", { judgeCode: "judge-code-123" });
  assert.equal(js.data.judge, true);
  assert.equal(js.data.visitorLeft, LIMITS.JUDGE_PER_DAY - 1);
});

test("a wrong judge code gets the public limits", async () => {
  const env = { BUDGET: fakeKV(), JUDGE_CODE: "judge-code-123" }, client = fakeClient(LIMITS.JUDGE_RESERVE);
  const r = await call(env, client, "/tryons", { method: "POST", judgeCode: "judge-code-124", json: body() });
  assert.equal(r.status, 402);
  const mk = (code) => new Request("https://x/", { headers: code ? { "X-Judge-Code": code } : {} });
  assert.equal(isJudge(mk("judge-code-123"), env), true);
  assert.equal(isJudge(mk(""), env), false);
  assert.equal(isJudge(mk("judge-code-123"), {}), false); // no code configured: nobody is a judge
});

test("nothing starts once the account is at the hard floor, even for judges", async () => {
  const env = { BUDGET: fakeKV(), JUDGE_CODE: "judge-code-123" }, client = fakeClient(LIMITS.HARD_FLOOR);
  const r = await call(env, client, "/tryons", { method: "POST", judgeCode: "judge-code-123", json: body() });
  assert.equal(r.status, 402);
  assert.equal(client.started.length, 0);
});

test("Clothsy errors keep their status, code and Retry-After", async () => {
  const env = { BUDGET: fakeKV() }, client = fakeClient();
  client.fail = new ClothsyError("Slow down", 429, "RATE_LIMITED", 7);
  const r = await call(env, client, "/tryons", { method: "POST", json: body() });
  assert.equal(r.status, 429);
  assert.equal(r.data.code, "RATE_LIMITED");
  assert.equal(r.headers.get("Retry-After"), "7");
  // A failed start is not counted against the visitor.
  client.fail = null;
  const s = await call(env, client, "/status");
  assert.equal(s.data.visitorLeft, LIMITS.PUBLIC_PER_VISITOR);
});

test("the result proxy only fetches Clothsy result URLs", async () => {
  const env = {}, client = fakeClient();
  const r = await call(env, client, "/result?u=" + encodeURIComponent("https://evil.example.com/x.jpg"));
  assert.equal(r.status, 400);
});
