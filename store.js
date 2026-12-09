// Everything Playlist remembers lives in this browser: small things in localStorage,
// the tallied listening history in IndexedDB. Nothing is sent to any server of ours
// (there isn't one).

export const KEYS = {
  scheme: 'playlist:scheme',
  settings: 'playlist:settings',
  clientId: 'playlist:clientId',
  auth: 'playlist:auth',
  pkce: 'playlist:pkce',
};

export function read(key, fallback = null) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
export function write(key, value) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

// ───────── IndexedDB: one record, the tallied history ─────────
const DB = 'playlist';
const STORE = 'history';

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export const saveHistory = (history) => tx('readwrite', (s) => s.put(history, 'current')).catch(() => {});
export const loadHistory = () => tx('readonly', (s) => s.get('current')).catch(() => null);
export const clearHistory = () => tx('readwrite', (s) => s.delete('current')).catch(() => {});

/** Forget everything this app has stored in this browser. */
export async function forgetEverything() {
  for (const key of Object.values(KEYS)) if (key !== KEYS.scheme) write(key, null);
  await clearHistory();
}
