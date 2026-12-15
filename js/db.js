/* IndexedDB 数据层。schema 版本号显式记录，便于未来迁移。 */

const DB_NAME = 'stillog';

/** 当前数据结构版本。结构变更时 +1，并在 MIGRATIONS 里补一步。 */
export const SCHEMA_VERSION = 1;

const DB_VERSION = SCHEMA_VERSION;

/**
 * 迁移表：key = 目标版本号，value = (db, tx) => void
 * 未来示例：
 *   2: (db, tx) => { const s = tx.objectStore('entries'); s.openCursor().onsuccess = ... }
 */
const MIGRATIONS = {
  1: (db) => {
    const entries = db.createObjectStore('entries', { keyPath: 'id' });
    entries.createIndex('date', 'date', { unique: true });
    entries.createIndex('updatedAt', 'updatedAt', { unique: false });

    const weekly = db.createObjectStore('weekly', { keyPath: 'id' });
    weekly.createIndex('weekStart', 'weekStart', { unique: true });

    const meta = db.createObjectStore('meta', { keyPath: 'key' });
    meta.createIndex('key', 'key', { unique: true });

    const settings = db.createObjectStore('settings', { keyPath: 'id' });
    settings.createIndex('id', 'id', { unique: true });
  },
};

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('浏览器不支持 IndexedDB'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction;
      for (let v = event.oldVersion + 1; v <= DB_VERSION; v++) {
        const step = MIGRATIONS[v];
        if (step) step(db, tx);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('数据库被其他标签页占用，请关闭后重试'));
  });
  return dbPromise;
}

async function withStore(name, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const store = tx.objectStore(name);
    let result;
    let request;
    try {
      request = fn(store);
    } catch (err) {
      reject(err);
      return;
    }
    if (request && 'onsuccess' in request) {
      request.onsuccess = () => { result = request.result; };
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('事务被中止'));
  });
}

export const db = {
  getAll: (storeName) => withStore(storeName, 'readonly', (s) => s.getAll()),
  get: (storeName, key) => withStore(storeName, 'readonly', (s) => s.get(key)),
  put: (storeName, value) => withStore(storeName, 'readwrite', (s) => s.put(value)),
  bulkPut: (storeName, values) =>
    withStore(storeName, 'readwrite', (s) => {
      values.forEach((v) => s.put(v));
      return null;
    }),
  remove: (storeName, key) => withStore(storeName, 'readwrite', (s) => s.delete(key)),
  clear: (storeName) => withStore(storeName, 'readwrite', (s) => s.clear()),
  count: (storeName) => withStore(storeName, 'readonly', (s) => s.count()),
};

export async function getMeta(key, fallback = null) {
  const rec = await db.get('meta', key).catch(() => null);
  return rec ? rec.value : fallback;
}

export async function setMeta(key, value) {
  return db.put('meta', { key, value });
}

export async function stampSchema() {
  const cur = await getMeta('schemaVersion', null);
  if (cur !== SCHEMA_VERSION) {
    await setMeta('schemaVersion', SCHEMA_VERSION);
    await setMeta('schemaUpdatedAt', new Date().toISOString());
  }
  return SCHEMA_VERSION;
}
