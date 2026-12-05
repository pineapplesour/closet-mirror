// Tiny IndexedDB wrapper. Everything the user adds stays in their browser:
// closet photos, their own photo, saved looks and wear history.
const DB = "closet-mirror";
const VERSION = 1;
const STORES = ["items", "looks", "steps", "kv"];

let dbp;
function open() {
  dbp ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => resolve(out && "result" in out ? out.result : out);
    t.onerror = () => reject(t.error);
  }));
}
export const db = {
  all: (store) => tx(store, "readonly", (s) => s.getAll()),
  get: (store, id) => tx(store, "readonly", (s) => s.get(id)),
  put: (store, value) => tx(store, "readwrite", (s) => s.put(value)),
  del: (store, id) => tx(store, "readwrite", (s) => s.delete(id)),
  clear: (store) => tx(store, "readwrite", (s) => s.clear()),
  async getKV(key, fallback = null) { const r = await this.get("kv", key); return r ? r.value : fallback; },
  setKV(key, value) { return this.put("kv", { id: key, value }); },
  async wipe() { for (const s of STORES) await this.clear(s); },
};
