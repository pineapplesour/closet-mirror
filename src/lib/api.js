// Browser -> our server (/api/*). The server holds the Clothsy key; the browser never does.
export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

// Judges get a code (in the submission's testing instructions, or as ?judge=… in the test link).
// It only lifts the public demo limits; the key itself never leaves the server.
export const judge = {
  get: () => { try { return localStorage.getItem("judgeCode") || ""; } catch { return ""; } },
  set: (c) => { try { c ? localStorage.setItem("judgeCode", c) : localStorage.removeItem("judgeCode"); } catch {} },
};

async function call(path, init = {}) {
  let res;
  const code = judge.get();
  if (code) init = { ...init, headers: { ...(init.headers || {}), "X-Judge-Code": code } };
  try { res = await fetch(path, init); }
  catch { throw new ApiError("You seem to be offline.", 0, "NETWORK"); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new ApiError(data.error || `HTTP ${res.status}`, res.status, data.code || "UNKNOWN");
    err.retryAfter = Number(res.headers.get("Retry-After")) || 0;
    throw err;
  }
  return data;
}

export const api = {
  status: () => call("/api/status"),
  upload(blob) {
    const f = new FormData();
    f.append("file", blob, "image.jpg");
    return call("/api/images", { method: "POST", body: f });
  },
  start(body) {
    return call("/api/tryons", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  },
  get: (id) => call(`/api/tryons/${encodeURIComponent(id)}`),
  async resultBlob(url) {
    const res = await fetch(`/api/result?u=${encodeURIComponent(url)}`);
    if (!res.ok) throw new ApiError("Result image expired.", res.status, "RESULT_EXPIRED");
    return res.blob();
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Retry transient failures with the same idempotency key, as the API guide asks. */
export async function withRetry(fn, { attempts = 4, onWait } = {}) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) {
      const transient = [0, 429, 500, 502, 503].includes(e.status) && e.code !== "DEMO_LIMIT";
      if (!transient || i >= attempts - 1) throw e;
      const wait = e.retryAfter ? e.retryAfter * 1000 : 1000 * 2 ** i;
      onWait?.(wait);
      await sleep(wait);
    }
  }
}

/** Poll every 2.5 s until success/failed; give up after ~3 minutes. */
export async function pollTryOn(id, { onTick, signal } = {}) {
  const t0 = performance.now();
  for (let n = 0; n < 72; n++) {
    if (signal?.aborted) throw new ApiError("Cancelled", 0, "CANCELLED");
    const r = await withRetry(() => api.get(id));
    onTick?.(r, performance.now() - t0);
    if (r.status === "success" || r.status === "failed") return r;
    await sleep(2500);
  }
  throw new ApiError("This try-on is taking too long. Please try again.", 0, "TIMEOUT");
}
