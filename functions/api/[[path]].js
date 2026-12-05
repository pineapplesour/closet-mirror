// Closet Mirror - server side (Cloudflare Pages Function).
// The Clothsy AI key lives only here (env.CLOTHSY_API_KEY). The browser never sees it.
//
// Routes
//   GET  /api/status            credits left + this visitor's remaining live try-ons
//   POST /api/images            multipart {file} -> Clothsy POST /images  -> {id, expiresAt}
//   POST /api/tryons            JSON {person, garment, title, consent, idempotencyKey} -> Clothsy POST /tryons
//   GET  /api/tryons/:id        -> Clothsy GET /tryons/:id (poll)
//   GET  /api/result?u=<url>    streams a finished result image (same bytes, AI label intact)
//
// Budget guard: every team gets a fixed number of credits, so live try-ons are
// limited per visitor per day (KV binding BUDGET) and stop before the key runs dry.

import { ClothsyClient, ClothsyError } from "../_lib/clothsy.js";
import { mockClient } from "../_lib/mock.js";

const PER_VISITOR_PER_DAY = 6;   // live try-ons a visitor can start per UTC day
const CREDIT_FLOOR = 8;          // keep this many credits for judging / demos

export async function onRequest(ctx) {
  const { request, env, params } = ctx;
  const path = "/" + (params.path || []).join("/");
  const method = request.method;
  try {
    const client = env.MOCK === "1" || !env.CLOTHSY_API_KEY
      ? mockClient(env, new URL(request.url).origin)
      : new ClothsyClient(env.CLOTHSY_API_KEY);

    if (method === "GET" && path === "/status") return status(client, env, request);
    if (method === "POST" && path === "/images") return uploadImage(client, request);
    if (method === "POST" && path === "/tryons") return startTryOn(client, env, request);
    const m = path.match(/^\/tryons\/([A-Za-z0-9_-]{6,80})$/);
    if (method === "GET" && m) return json(await client.getTryOn(m[1]));
    if (method === "GET" && path === "/result") return result(request, env);
    return json({ error: "Not found", code: "NOT_FOUND" }, 404);
  } catch (err) {
    if (err instanceof ClothsyError) {
      const headers = err.retryAfter ? { "Retry-After": String(err.retryAfter) } : {};
      return json({ error: err.message, code: err.code }, err.status, headers);
    }
    return json({ error: "Something went wrong on our side.", code: "INTERNAL_ERROR" }, 500);
  }
}

async function status(client, env, request) {
  const account = await client.account().catch(() => null);
  const used = await visitorUsage(env, request);
  return json({
    live: !!account,
    mock: env.MOCK === "1" || !env.CLOTHSY_API_KEY,
    credits: account ? account.credits : null,
    visitorLeft: Math.max(0, PER_VISITOR_PER_DAY - used),
    perVisitor: PER_VISITOR_PER_DAY,
  });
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
  if (body.consent !== true) return json({ error: "Consent is required before a try-on.", code: "CONSENT_REQUIRED" }, 403);
  const key = String(body.idempotencyKey || "");
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) return json({ error: "Missing idempotency key.", code: "MISSING_IDEMPOTENCY_KEY" }, 400);

  const person = pickImage(body.person, "person");
  const garment = pickImage(body.garment, "garment");
  if (!person || !garment) return json({ error: "Give one person image and one garment image.", code: "INVALID_REQUEST" }, 400);

  // A retry of the same click (same idempotency key) is free on Clothsy's side, so it doesn't count twice here either.
  const seenKey = `idem:${key}`;
  const seen = env.BUDGET ? await env.BUDGET.get(seenKey) : null;
  if (!seen) {
    const used = await visitorUsage(env, request);
    if (used >= PER_VISITOR_PER_DAY) {
      return json({ error: `This demo allows ${PER_VISITOR_PER_DAY} live try-ons per visitor per day. Saved looks and sample looks still work.`, code: "DEMO_LIMIT" }, 429);
    }
    const account = await client.account().catch(() => null);
    if (account && account.credits <= CREDIT_FLOOR) {
      return json({ error: "The shared demo credits are nearly used up. Sample looks still work.", code: "DEMO_CREDITS_LOW" }, 402);
    }
  }

  const started = await client.createTryOn({
    ...person, ...garment,
    title: typeof body.title === "string" ? body.title.slice(0, 120) : undefined,
    consent: true,
  }, key);

  if (!seen && env.BUDGET) {
    await env.BUDGET.put(seenKey, "1", { expirationTtl: 86400 });
    await bumpVisitor(env, request);
  }
  return json(started, 202);
}

function pickImage(spec, role) {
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
  const isMock = env.MOCK === "1" || !env.CLOTHSY_API_KEY;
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

async function visitorId(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const day = new Date().toISOString().slice(0, 10);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${ip}|${day}`));
  return "v:" + [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function visitorUsage(env, request) {
  if (!env.BUDGET) return 0;
  return Number(await env.BUDGET.get(await visitorId(request))) || 0;
}
async function bumpVisitor(env, request) {
  const id = await visitorId(request);
  const n = (Number(await env.BUDGET.get(id)) || 0) + 1;
  await env.BUDGET.put(id, String(n), { expirationTtl: 2 * 86400 });
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}
