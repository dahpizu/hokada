// Keeps a half-filled form on this phone so a reload doesn't wipe it.
// Text goes in localStorage; photos (Blobs) go in IndexedDB.
// Everything is best effort: private browsing or a full phone just means no draft.

const DB_NAME = "hokada-drafts";
const STORE = "photos";

export function loadTextDraft(key) {
  try {
    const raw = localStorage.getItem(key);
    const value = raw ? JSON.parse(raw) : null;
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

export function saveTextDraft(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: carry on without a draft.
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("No IndexedDB"));
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, run) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const result = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(result?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadPhotoDraft(key) {
  try {
    const value = await withStore("readonly", (store) => store.get(key));
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

export async function savePhotoDraft(key, photos) {
  try {
    await withStore("readwrite", (store) => store.put(photos, key));
  } catch {
    // No draft for photos on this browser.
  }
}

export async function clearDraft(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
  try {
    await withStore("readwrite", (store) => store.delete(key));
  } catch {
    // ignore
  }
}
