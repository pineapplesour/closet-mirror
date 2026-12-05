// Offline stand-in for the Clothsy API, used when no CLOTHSY_API_KEY is set (local dev, tests).
// Stateless: the try-on id encodes when it started, so polling works across edge isolates.
export function mockClient(env, origin = "") {
  let credits = 42;
  return {
    async account() { return { credits, scope: "mock" }; },
    async uploadImage() {
      return { id: "img_mock_" + crypto.randomUUID().replace(/-/g, ""), expiresAt: new Date(Date.now() + 864e5).toISOString() };
    },
    async createTryOn(payload) {
      credits--;
      const id = "mock-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
      return { id, status: "pending", pollUrl: `/api/v1/tryons/${id}` };
    },
    async getTryOn(id) {
      const started = parseInt(id.split("-")[1], 36) || 0;
      if (Date.now() - started < 3500) return { id, status: "pending", resultUrl: null };
      return { id, status: "success", resultUrl: `${origin}/mock-result.jpg` };
    },
  };
}
