// Campaigns are kept in this browser's IndexedDB; settings in localStorage.
const DB_NAME = "ai-adventure";
const STORE = "campaigns";
let dbPromise;

function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const listCampaigns = () => tx("readonly", (s) => s.getAll());
export const getCampaign = (id) => tx("readonly", (s) => s.get(id));
export const saveCampaign = (c) => tx("readwrite", (s) => s.put({ ...c, updated: Date.now() }));
export const deleteCampaign = (id) => tx("readwrite", (s) => s.delete(id));

const SETTINGS_KEY = "ai-adventure.settings";
export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) ?? {}; } catch { return {}; }
}
export function saveSettings(s) { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); }

// Ask the browser not to clear our data when space runs low.
navigator.storage?.persist?.().catch(() => {});
