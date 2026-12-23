// Campaigns are kept in this browser's IndexedDB; settings in localStorage.
const DB_NAME = "ai-adventure";
const STORE = "campaigns";
const LIB = "library"; // the player's own characters and personas for chats: {key: "kind/id", kind, item}
let dbPromise;

function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: "id" });
      if (!d.objectStoreNames.contains(LIB)) d.createObjectStore(LIB, { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(mode, fn, store = STORE) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const listCampaigns = () => tx("readonly", (s) => s.getAll());
export const getCampaign = (id) => tx("readonly", (s) => s.get(id));
export const saveCampaign = (c) => tx("readwrite", (s) => s.put({ ...c, updated: Date.now() }));
export const deleteCampaign = (id) => tx("readwrite", (s) => s.delete(id));

// The library, in the shape chat-ui.js expects.
export const library = {
  listLib: async (kind) => (await tx("readonly", (s) => s.getAll(), LIB)).filter((r) => r.kind === kind).map((r) => r.item),
  saveLib: (kind, item) => tx("readwrite", (s) => s.put({ key: `${kind}/${item.id}`, kind, item }), LIB),
  removeLib: (kind, id) => tx("readwrite", (s) => s.delete(`${kind}/${id}`), LIB),
};

const SETTINGS_KEY = "ai-adventure.settings";
export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) ?? {}; } catch { return {}; }
}
export function saveSettings(s) { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); }

// Ask the browser not to clear our data when space runs low.
navigator.storage?.persist?.().catch(() => {});
