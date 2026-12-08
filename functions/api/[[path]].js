// Closet Mirror - Cloudflare Pages Function entry point.
// The Clothsy AI key lives only here (env.CLOTHSY_API_KEY). The browser never sees it.
// All routing, consent and credit-budget logic is in ../_lib/server.js (tested in test/server.test.js).

import { ClothsyClient } from "../_lib/clothsy.js";
import { mockClient } from "../_lib/mock.js";
import { handle, json } from "../_lib/server.js";

export async function onRequest(ctx) {
  const { request, env, params } = ctx;
  // The simulated API is only used when explicitly enabled (local dev). A deployment without
  // a key fails loudly instead of showing fake results.
  if (env.MOCK !== "1" && !env.CLOTHSY_API_KEY) {
    return json({ error: "Try-on is not configured on this server.", code: "UNAVAILABLE" }, 503);
  }
  const client = env.MOCK === "1" ? mockClient(env, new URL(request.url).origin) : new ClothsyClient(env.CLOTHSY_API_KEY);
  return handle({ request, env, path: "/" + (params.path || []).join("/"), client });
}
