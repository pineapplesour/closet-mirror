// Closet Mirror - server logic, kept free of Cloudflare specifics so it can be tested in Node
// (test/server.test.js) with a fake KV store and a fake Clothsy client.
//
// Routes
//   GET  /api/status            credits left + this visitor's remaining live try-ons
//   POST /api/images            multipart {file} -> Clothsy POST /images  -> {id, expiresAt}
//   POST /api/tryons            JSON {person, garment, title, consent, consentRecord, idempotencyKey} -> Clothsy POST /tryons
//   GET  /api/tryons/:id        -> Clothsy GET /tryons/:id (poll)
//   GET  /api/result?u=<url>    streams a finished result image (same bytes, AI label intact)
//
// Credit budget. The team key has a fixed number of credits that must last until judging ends,
// so there are two pools:
//   - public visitors: a few live try-ons per visitor per day, a small daily total, and they stop
//     once the account is down to JUDGE_RESERVE credits;
//   - judges: anyone holding the judge code (env.JUDGE_CODE, sent as X-Judge-Code) skips the
//     public limits and can use the reserve, down to HARD_FLOOR.
// A retry of the same click (same idempotency key) is never counted twice.

import { ClothsyError } from "./clothsy.js";

export const LIMITS = {
  PUBLIC_PER_VISITOR: 4,  // live try-ons one public visitor can start per UTC day
  PUBLIC_PER_DAY: 8,      // all public visitors together per UTC day
  JUDGE_RESERVE: 40,      // public try-ons stop when credits fall to this; the rest is for judges
  JUDGE_PER_DAY: 30,      // all judge-code try-ons together per UTC day
  HARD_FLOOR: 1,          // never start a try-on below this many credits
};

export async function handle({ request, env, path, client }) {
  const method = request.method;
  try {
    if (method === "GET" && path === "/status") return await status(client, env, request);
    if (method === "POST" && path === "/images") return await uploadImage(client, request);
    if (method === "POST" && path === "/tryons") return await startTryOn(client, env, request);
    const m = path.match(/^\/tryons\/([A-Za-z0-9_-]{6,80})$/);
    if (method === "GET" && m) return json(await client.getTryOn(m[1]));
    if (method === "GET" && path === "/result") return await result(request, env);
    return json({ error: "Not found", code: "NOT_FOUND" }, 404);
  } catch (err) {
    if (err instanceof ClothsyError) {
      const headers = err.retryAfter ? { "Retry-After": String(err.retryAfter) } : {};
      return json({ error: err.message, code: err.code }, err.status, headers);
    }
    return json({ error: "Something went wrong on our side.", code: "INTERNAL_ERROR" }, 500);
  }
}

/** Constant-time comparison of the judge code (no early exit on the first wrong character). */
export function isJudge(request, env) {
  const want = String(env.JUDGE_CODE || "");
  const got = String(request.headers.get("X-Judge-Code") || "");
  if (want.length < 6 || got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

async function status(client, env, request) {
  const account = await client.account().catch(() => null);
  const judge = isJudge(request, env);
  const left = await liveLeft(env, request, judge, account);
  return json({
    live: !!account,
    mock: env.MOCK === "1",
    credits: account ? account.credits : null,
    judge,
    visitorLeft: left,
    perVisitor: judge ? LIMITS.JUDGE_PER_DAY : LIMITS.PUBLIC_PER_VISITOR,
  });
}

/** How many more live try-ons this caller can start today. */
async function liveLeft(env, request, judge, account) {
  const credits = account ? account.credits : Infinity;
  if (judge) {
    const used = await counter(env, dayKey("j"));
    return Math.max(0, Math.min(LIMITS.JUDGE_PER_DAY - used, credits - LIMITS.HARD_FLOOR));
  }
  const mine = await counter(env, await visitorKey(request));
  const all = await counter(env, dayKey("g"));
  return Math.max(0, Math.min(LIMITS.PUBLIC_PER_VISITOR - mine, LIMITS.PUBLIC_PER_DAY - all, credits - LIMITS.JUDGE_RESERVE));
}

async function uploadImage(client, request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!file || typeof file === "string") return json({ error: "Attach an image as 'file'.", code: "UNSUPPORTED_IMAGE" }, 400);
  if (file.size > 4 * 1024 * 1024) return json({ error: "Image is larger than 4 MB.", code: "IMAGE_TOO_LARGE" }, 413);
  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  return json(await client.uploadImage(await file.arrayBuffer(), type), 201);
}

async function startTryOn(client, env, request) {
  const body = await request.json().catch(() => ({}));
  // The browser sends consent only after the user ticked the adult-consent box for this photo,
  // together with when that happened and which photo it was. The server checks that the record
  // is there and well-formed; it cannot verify who is in the photo.
  const c = body.consentRecord || {};
  if (body.consent !== true || !/^\d{4}-\d\d-\d\dT/.test(String(c.at || "")) || !/^[a-z0-9-]{6,40}$/.test(String(c.photo || ""))) {
    return json({ error: "Consent is required before a try-on.", code: "CONSENT_REQUIRED" }, 403);
  }
  const key = String(body.idempotencyKey || "");
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) return json({ error: "Missing idempotency key.", code: "MISSING_IDEMPOTENCY_KEY" }, 400);

  const person = pickImage(body.person, "person");
  const garment = pickImage(body.garment, "garment");
  if (!person || !garment) return json({ error: "Give one person image and one garment image.", code: "INVALID_REQUEST" }, 400);

  const judge = isJudge(request, env);
  const seenKey = `idem:${key}`;
  const seen = env.BUDGET ? await env.BUDGET.get(seenKey) : null;
  if (!seen) {
    const account = await client.account().catch(() => null);
    const credits = account ? account.credits : Infinity;
    if (credits <= LIMITS.HARD_FLOOR) {
      return json({ error: "The demo credits are used up. Sample looks and saved looks still work.", code: "DEMO_CREDITS_LOW" }, 402);
    }
    if (judge) {
      if ((await counter(env, dayKey("j"))) >= LIMITS.JUDGE_PER_DAY) {
        return json({ error: "Today's judge try-ons are used up. Please come back tomorrow (UTC).", code: "DEMO_LIMIT" }, 429);
      }
    } else {
      if (credits <= LIMITS.JUDGE_RESERVE) {
        return json({ error: "Public live try-ons are paused so the remaining credits last through judging. Sample looks still work.", code: "DEMO_CREDITS_LOW" }, 402);
      }
      if ((await counter(env, dayKey("g"))) >= LIMITS.PUBLIC_PER_DAY) {
        return json({ error: "Today's shared live try-ons are used up. Sample looks and saved looks still work - please come back tomorrow.", code: "DEMO_LIMIT" }, 429);
      }
      if ((await counter(env, await visitorKey(request))) >= LIMITS.PUBLIC_PER_VISITOR) {
        return json({ error: `This demo allows ${LIMITS.PUBLIC_PER_VISITOR} live try-ons per visitor per day. Saved looks and sample looks still work.`, code: "DEMO_LIMIT" }, 429);
      }
    }
  }

  const started = await client.createTryOn({
    ...person, ...garment,
    title: typeof body.title === "string" ? body.title.slice(0, 120) : undefined,
    consent: true,
  }, key);

  if (!seen && env.BUDGET) {
    await env.BUDGET.put(seenKey, "1", { expirationTtl: 86400 });
    if (judge) await bump(env, dayKey("j"), 3 * 86400);
    else {
      await bump(env, await visitorKey(request), 2 * 86400);
      await bump(env, dayKey("g"), 3 * 86400);
    }
  }
  return json(started, 202);
}

export function pickImage(spec, role) {
  if (!spec || typeof spec !== "object") return null;
  const Role = role === "person" ? "person" : "garment";
  if (typeof spec.imageId === "string" && spec.imageId.startsWith("img_") && spec.imageId.length <= 700) {
    return { [`${Role}ImageId`]: spec.imageId };
  }
  if (typeof spec.url === "string" && /^https:\/\/[^\s]+$/.test(spec.url) && spec.url.length <= 2000) {
    return { [`${Role}ImageUrl`]: spec.url };
  }
  return null;
}

// Result images are public for 24 h. The browser keeps a copy in IndexedDB so saved looks
// outlive that window; this proxy only exists because the result host may not send CORS headers.
async function result(request, env) {
  const u = new URL(request.url).searchParams.get("u") || "";
  let target;
  try { target = new URL(u); } catch { return json({ error: "Bad url", code: "INVALID_REQUEST" }, 400); }
  const isMock = env.MOCK === "1";
  const allowed =
    (target.protocol === "https:" && target.hostname === "api.clothsyai.fabricvton.com") ||
    (isMock && target.origin === new URL(request.url).origin);
  if (!allowed) return json({ error: "Only Clothsy result URLs can be fetched.", code: "INVALID_REQUEST" }, 400);
  const r = await fetch(target.toString(), { redirect: "manual" });
  if (!r.ok) return json({ error: "Result image has expired.", code: "RESULT_EXPIRED" }, 410);
  return new Response(r.body, {
    headers: {
      "Content-Type": r.headers.get("Content-Type") || "image/jpeg",
      "Cache-Control": "private, max-age=86400",
    },
  });
}

/** Visitors are counted by a daily hash of their IP; the IP itself is never stored. */
async function visitorKey(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const day = new Date().toISOString().slice(0, 10);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ip}|${day}`));
  return "v:" + [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const dayKey = (pool) => `${pool}:${new Date().toISOString().slice(0, 10)}`;
async function counter(env, key) {
  return env.BUDGET ? Number(await env.BUDGET.get(key)) || 0 : 0;
}
async function bump(env, key, ttl) {
  await env.BUDGET.put(key, String((await counter(env, key)) + 1), { expirationTtl: ttl });
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}
