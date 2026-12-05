// Minimal Clothsy AI client for edge runtimes (fetch only, no SDK dependency).
// Follows the API guide: retry 429/500/502/503 and network errors with the SAME
// Idempotency-Key, back off 1s -> 2s -> 4s, honour Retry-After, never retry 4xx.

const BASE = "https://api.clothsyai.fabricvton.com/api/v1";
const RETRYABLE = new Set([429, 500, 502, 503]);

export class ClothsyError extends Error {
  constructor(message, status, code, retryAfter) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export class ClothsyClient {
  constructor(apiKey, { base = BASE, attempts = 3 } = {}) {
    this.apiKey = apiKey;
    this.base = base;
    this.attempts = attempts;
  }

  async request(method, path, { body, headers = {}, retry = true } = {}) {
    let lastErr;
    for (let i = 0; i < (retry ? this.attempts : 1); i++) {
      let res;
      try {
        res = await fetch(this.base + path, {
          method,
          body,
          headers: { Authorization: `Bearer ${this.apiKey}`, ...headers },
        });
      } catch (e) {
        lastErr = new ClothsyError("Could not reach the try-on service.", 503, "UNAVAILABLE");
        await sleep(1000 * 2 ** i);
        continue;
      }
      const text = await res.text();
      let data = {};
      try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text.slice(0, 200) }; }
      if (res.ok) return data;
      const retryAfter = Number(res.headers.get("Retry-After")) || 0;
      lastErr = new ClothsyError(data.error || `HTTP ${res.status}`, res.status, data.code || "UNKNOWN", retryAfter);
      if (!retry || !RETRYABLE.has(res.status)) throw lastErr;
      // Don't hold an edge request open for long: wait briefly, else hand Retry-After back to the browser.
      const wait = retryAfter ? retryAfter * 1000 : 1000 * 2 ** i;
      if (wait > 8000) throw lastErr;
      await sleep(wait);
    }
    throw lastErr;
  }

  account() {
    return this.request("GET", "/account");
  }

  uploadImage(bytes, contentType = "image/jpeg") {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: contentType }), contentType === "image/png" ? "image.png" : "image.jpg");
    return this.request("POST", "/images", { body: form });
  }

  createTryOn(payload, idempotencyKey) {
    return this.request("POST", "/tryons", {
      body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    });
  }

  getTryOn(id) {
    return this.request("GET", `/tryons/${encodeURIComponent(id)}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
