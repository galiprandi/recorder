const DB_NAME = 'recorder-local-journal';
const DB_VERSION = 1;
const KV = 'kv';
const SESSIONS = 'sessions';
const CHUNKS = 'chunks';

let dbPromise = null;

export function openRecorderDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(SESSIONS)) db.createObjectStore(SESSIONS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(CHUNKS)) {
        const chunks = db.createObjectStore(CHUNKS, { keyPath: ['sessionId', 'index'] });
        chunks.createIndex('bySession', 'sessionId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open local journal'));
    request.onblocked = () => reject(new Error('Local journal is blocked by another tab'));
  });
  return dbPromise;
}

function transaction(db, storeName, mode, work) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    Promise.resolve()
      .then(() => work(store))
      .then((value) => { result = value; })
      .catch(reject);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

export async function kvGet(key) {
  const db = await openRecorderDb();
  return transaction(db, KV, 'readonly', (store) => requestValue(store.get(key)).then((row) => row?.value));
}

export async function kvSet(key, value) {
  const db = await openRecorderDb();
  return transaction(db, KV, 'readwrite', (store) => store.put({ key, value }));
}

export async function putSession(session) {
  const db = await openRecorderDb();
  return transaction(db, SESSIONS, 'readwrite', (store) => store.put({ ...session, updatedAt: new Date().toISOString() }));
}

export async function allSessions() {
  const db = await openRecorderDb();
  return transaction(db, SESSIONS, 'readonly', (store) => requestValue(store.getAll()));
}

export async function addChunk(sessionId, index, blob) {
  const db = await openRecorderDb();
  return transaction(db, CHUNKS, 'readwrite', (store) => store.put({
    sessionId,
    index,
    blob,
    bytes: blob.size,
    createdAt: new Date().toISOString(),
  }));
}

export async function getChunks(sessionId) {
  const db = await openRecorderDb();
  const rows = await transaction(db, CHUNKS, 'readonly', (store) => {
    const index = store.index('bySession');
    return requestValue(index.getAll(sessionId));
  });
  return rows.sort((a, b) => a.index - b.index);
}

export async function deleteChunks(sessionId) {
  const db = await openRecorderDb();
  return transaction(db, CHUNKS, 'readwrite', (store) => new Promise((resolve, reject) => {
    const request = store.index('bySession').openKeyCursor(sessionId);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve();
        return;
      }
      store.delete(cursor.primaryKey);
      cursor.continue();
    };
    request.onerror = () => reject(request.error || new Error('Could not delete recording chunks'));
  }));
}

export async function deleteSession(sessionId) {
  const db = await openRecorderDb();
  await deleteChunks(sessionId);
  return transaction(db, SESSIONS, 'readwrite', (store) => store.delete(sessionId));
}
