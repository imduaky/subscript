/**
 * IndexedDB storage engine for Backendless (Local) Mode.
 * Stores nodes, node groups, and node overrides without encryption in the browser,
 * while backend connection settings live in LocalStorage.
 */

const DB_NAME = 'subscript_local_db';
const DB_VERSION = 1;
const STORES = ['nodes', 'groups', 'overrides'];

function openLocalDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const storeName of STORES) {
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(storeName, mode, operation) {
  const db = await openLocalDb();
  return new Promise((resolve, reject) => {
    let result;
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const request = operation(store);
    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => {
      db.close();
      reject(request.error);
    };
    tx.oncomplete = () => {
      db.close();
      resolve(result);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error || new Error('IndexedDB transaction aborted'));
    };
  });
}

function generateId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export const localDb = {
  async list(storeName) {
    const items = await withStore(storeName, 'readonly', (s) => s.getAll());
    return items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  },

  async save(storeName, item) {
    const now = Date.now();
    const record = {
      ...item,
      id: item.id || generateId(),
      canEdit: true,
      isPrivate: false,
      createdAt: item.createdAt || now,
      updatedAt: now,
    };
    await withStore(storeName, 'readwrite', (s) => s.put(record));
    return record;
  },

  async remove(storeName, id) {
    await withStore(storeName, 'readwrite', (s) => s.delete(id));
  },

  async clearAll() {
    const db = await openLocalDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORES, 'readwrite');
      for (const name of STORES) {
        tx.objectStore(name).clear();
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  },
};
