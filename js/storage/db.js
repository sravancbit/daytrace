/* =========================================================================
   db.js — low-level access to the on-device database (IndexedDB).

   Only this file talks to IndexedDB directly. Everything else uses
   repository.js, which knows what an Entry or an Answer is.

   Stores (like tables):
     entries  — one per check-in moment          (indexed by day)
     answers  — one per answered/skipped question (indexed by day)
     meta     — small settings, e.g. user_id      (key/value)
     notes    — voice / typed notes               (indexed by day)   [v2]
     audio    — raw recordings (Blob), one per note                  [v2]
     backup   — what has been backed up already (key/value)          [v3]

   onWrite(fn): fn(storeName) is called after every change, so the
   backup (js/backup/) can send it to Google Drive.

   Tests use a separate database (configureDb('daytrace-test')) so they
   never touch real data.
   ========================================================================= */

const DB_VERSION = 3;
let dbName = 'daytrace';
let dbPromise = null;

/** Choose which database to use. Call before any other function. */
export function configureDb(name) {
  if (dbPromise) dbPromise.then((db) => db.close());
  dbName = name;
  dbPromise = null;
}

export function getDbName() {
  return dbName;
}

// Turn an IndexedDB request into a Promise
function done(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function open() {
  if (!dbPromise) {
    const request = indexedDB.open(dbName, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      const oldVersion = event.oldVersion;
      // Version 1: initial structure. Later versions add their own block
      // below; existing blocks are never edited.
      if (!db.objectStoreNames.contains('entries')) {
        db.createObjectStore('entries', { keyPath: 'id' }).createIndex('day', 'day');
      }
      if (!db.objectStoreNames.contains('answers')) {
        db.createObjectStore('answers', { keyPath: 'id' }).createIndex('day', 'day');
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      // Version 2 (Step 3b): voice notes and their recordings
      if (oldVersion < 2) {
        if (!db.objectStoreNames.contains('notes')) {
          db.createObjectStore('notes', { keyPath: 'id' }).createIndex('day', 'day');
        }
        if (!db.objectStoreNames.contains('audio')) {
          db.createObjectStore('audio', { keyPath: 'id' });
        }
      }
      // Version 3 (Step 3c): backup bookkeeping
      if (oldVersion < 3 && !db.objectStoreNames.contains('backup')) {
        db.createObjectStore('backup', { keyPath: 'key' });
      }
    };
    dbPromise = done(request);
  }
  return dbPromise;
}

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

// ---------- change listeners ----------------------------------------------

const writeListeners = [];

/** Call fn(storeName) after every change to the database */
export function onWrite(fn) {
  writeListeners.push(fn);
}

function changed(storeName) {
  for (const fn of writeListeners) {
    try { fn(storeName); } catch (e) { console.error(e); }
  }
}

/** Insert or replace a record */
export async function put(storeName, record) {
  const result = await done((await store(storeName, 'readwrite')).put(record));
  changed(storeName);
  return result;
}

/** Get one record by its key */
export async function get(storeName, key) {
  return done((await store(storeName)).get(key));
}

/** All records of a store for one day ("2026-12-20") */
export async function getByDay(storeName, day) {
  return done((await store(storeName)).index('day').getAll(day));
}

/** Every record in a store */
export async function getAll(storeName) {
  return done((await store(storeName)).getAll());
}

/** Empty a whole store (used for backup bookkeeping when disconnecting) */
export async function clear(storeName) {
  const result = await done((await store(storeName, 'readwrite')).clear());
  changed(storeName);
  return result;
}

/** Remove a record for good (raw recordings, backup bookkeeping) */
export async function remove(storeName, key) {
  const result = await done((await store(storeName, 'readwrite')).delete(key));
  changed(storeName);
  return result;
}

/** Close the connection (tests use this before deleting the database) */
export async function close() {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

/** Delete the whole database. Used by tests only. */
export async function deleteDatabase() {
  await close();
  return done(indexedDB.deleteDatabase(dbName));
}
