// db.js — All IndexedDB access for Ascent (formerly Gym Tracker).
// Owns the data schema version and the ordered list of migrations, keeps automatic
// safety snapshots before migrations and imports, and handles full export/import.
//
// HOW MIGRATIONS WORK
// Each migration is a pure function that takes all data as a plain object
//   { settings: [...], exercises: [...], templates: [...], sessions: [...] }
// and returns the upgraded object. The same functions upgrade the data on the phone
// AND older backup files being imported. Unknown fields are always passed through untouched.
// To change the data structure: add a new entry at the end of MIGRATIONS with the next `to`.

const DB_NAME = 'gym-tracker';
// Structural version (which object stores exist). Only bump when adding a new store.
// 2: added bodyweight, runs, photos.
const IDB_VERSION = 2;

// Stores that hold user data (exported/imported). Value = the record's key field.
const DATA_STORES = { settings: 'key', exercises: 'id', templates: 'id', sessions: 'id', bodyweight: 'id', runs: 'id' };
// Stores not in the JSON backup: internal ones, and photos (too big; they have their own backup).
const INTERNAL_STORES = { meta: 'key', snapshots: 'id', photos: 'id' };

const MAX_SNAPSHOTS = 5;
const BACKUP_APP_ID = 'gym-tracker';

export const DEFAULT_SETTINGS = { key: 'app', defaultRestSec: 90, lastBackupAt: null };

export const MIGRATIONS = [
  {
    to: 1,
    description: 'Initial data structure',
    up(data) {
      // Make sure the app settings record exists and has every default field.
      let app = data.settings.find((s) => s.key === 'app');
      if (!app) {
        app = { ...DEFAULT_SETTINGS };
        data.settings.push(app);
      }
      for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
        if (!(k in app)) app[k] = v;
      }
      return data;
    },
  },
  {
    to: 2,
    description: 'Add body weight log and runs',
    up(data) {
      // New, empty lists. Nothing existing changes.
      data.bodyweight = Array.isArray(data.bodyweight) ? data.bodyweight : [];
      data.runs = Array.isArray(data.runs) ? data.runs : [];
      return data;
    },
  },
  {
    to: 3,
    description: 'Add running records entered by hand',
    up(data) {
      // settings.runRecords: { '1000' | '5000' | '10000': { sec, date } }. Nothing existing changes.
      for (const s of data.settings) if (s.key === 'app' && !s.runRecords) s.runRecords = {};
      return data;
    },
  },
];

export const SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].to;

// ---------- low-level helpers ----------

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const all = { ...DATA_STORES, ...INTERNAL_STORES };
      for (const [name, keyPath] of Object.entries(all)) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The database is busy. Close other open copies of the app and try again.'));
  });
  return dbPromise;
}

function reqP(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Database write was cancelled'));
  });
}

function keyOf(store, record) {
  return record[DATA_STORES[store]];
}

// ---------- simple record access (used by screens) ----------

export async function getAll(store) {
  const db = await openDB();
  return reqP(db.transaction(store).objectStore(store).getAll());
}

export async function get(store, key) {
  const db = await openDB();
  return reqP(db.transaction(store).objectStore(store).get(key));
}

export async function put(store, value) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  await txDone(tx);
  return value;
}

export async function remove(store, key) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await txDone(tx);
}

// Saves several records in one go (all-or-nothing). Used e.g. when reordering templates.
export async function putMany(store, values) {
  const db = await openDB();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const v of values) os.put(v);
  await txDone(tx);
}

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// ---------- settings ----------

export async function getSettings() {
  const stored = await get('settings', 'app');
  return { ...DEFAULT_SETTINGS, ...(stored || {}) };
}

export async function updateSettings(patch) {
  const current = await getSettings();
  return put('settings', { ...current, ...patch, key: 'app' });
}

// ---------- whole-database read/write ----------

function emptyData() {
  const data = {};
  for (const s of Object.keys(DATA_STORES)) data[s] = [];
  return data;
}

async function readAllData() {
  const db = await openDB();
  const names = Object.keys(DATA_STORES);
  const tx = db.transaction(names);
  const results = await Promise.all(names.map((s) => reqP(tx.objectStore(s).getAll())));
  const data = {};
  names.forEach((s, i) => { data[s] = results[i]; });
  return data;
}

// Replaces ALL user data in one atomic transaction (all-or-nothing).
async function writeAllData(data, schemaVersion) {
  const db = await openDB();
  const names = Object.keys(DATA_STORES);
  const tx = db.transaction([...names, 'meta'], 'readwrite');
  for (const s of names) {
    const os = tx.objectStore(s);
    os.clear();
    for (const record of data[s] || []) os.put(record);
  }
  tx.objectStore('meta').put({ key: 'schemaVersion', value: schemaVersion });
  await txDone(tx);
}

export async function getStoredSchemaVersion() {
  const rec = await get('meta', 'schemaVersion');
  return rec ? rec.value : 0;
}

function migrateData(data, fromVersion) {
  let out = structuredClone(data);
  for (const s of Object.keys(DATA_STORES)) if (!Array.isArray(out[s])) out[s] = [];
  for (const m of MIGRATIONS) {
    if (m.to > fromVersion) out = m.up(out);
  }
  return out;
}

// ---------- safety snapshots ----------

async function saveSnapshot(data, schemaVersion, reason) {
  const db = await openDB();
  const snap = { id: newId(), createdAt: new Date().toISOString(), schemaVersion, reason, data };
  const tx = db.transaction('snapshots', 'readwrite');
  tx.objectStore('snapshots').put(snap);
  await txDone(tx);
  // Keep only the newest few.
  const all = (await getAll('snapshots')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const old of all.slice(MAX_SNAPSHOTS)) await remove('snapshots', old.id);
}

export async function listSnapshots() {
  const all = await getAll('snapshots');
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// A snapshot in the same format as an export file, so it can be imported again.
export function snapshotAsBackup(snap) {
  return { app: BACKUP_APP_ID, schemaVersion: snap.schemaVersion, exportedAt: snap.createdAt, data: snap.data };
}

function hasAnyData(data) {
  return ['exercises', 'templates', 'sessions', 'bodyweight', 'runs'].some((s) => (data[s] || []).length > 0);
}

// ---------- startup ----------

// Opens the database and runs any pending migrations. Call once before anything else.
export async function initDB() {
  await openDB();
  const from = await getStoredSchemaVersion();
  if (from > SCHEMA_VERSION) {
    const err = new Error(
      `Your data was saved by a newer version of the app (data v${from}, app v${SCHEMA_VERSION}). ` +
      'Close the app completely and open it again to load the update. Your data has not been touched.'
    );
    err.code = 'NEWER_DATA';
    throw err;
  }
  if (from < SCHEMA_VERSION) {
    const before = await readAllData();
    if (from > 0 || hasAnyData(before)) {
      await saveSnapshot(before, from, `Before data update v${from} → v${SCHEMA_VERSION}`);
    }
    const after = migrateData(before, from);
    await writeAllData(after, SCHEMA_VERSION);
  }
  return { migratedFrom: from, schemaVersion: SCHEMA_VERSION };
}

// ---------- export ----------

export async function exportData() {
  return {
    app: BACKUP_APP_ID,
    schemaVersion: await getStoredSchemaVersion(),
    exportedAt: new Date().toISOString(),
    data: await readAllData(),
  };
}

export async function dataSummary(data) {
  const d = data || (await readAllData());
  const finished = (d.sessions || []).filter((s) => s.endedAt);
  const dates = finished.map((s) => s.startedAt).filter(Boolean).sort();
  return {
    exercises: (d.exercises || []).length,
    templates: (d.templates || []).length,
    sessions: finished.length,
    bodyweight: (d.bodyweight || []).length,
    runs: (d.runs || []).length,
    firstSession: dates[0] || null,
    lastSession: dates[dates.length - 1] || null,
  };
}

// ---------- import ----------

// Checks a backup file's text. Returns { ok: true, backup, summary, unknownSections }
// or { ok: false, error }.
export async function parseBackup(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, error: "This file isn't valid JSON, so it can't be an Ascent backup." };
  }
  if (!obj || typeof obj !== 'object' || obj.app !== BACKUP_APP_ID) {
    return { ok: false, error: "This file isn't an Ascent backup." };
  }
  const v = obj.schemaVersion;
  if (!Number.isInteger(v) || v < 1) {
    return { ok: false, error: 'This backup has no valid version number, so it can’t be read safely.' };
  }
  if (v > SCHEMA_VERSION) {
    return { ok: false, error: `This backup was made by a newer version of the app (v${v}). Update the app first, then import.` };
  }
  if (!obj.data || typeof obj.data !== 'object') {
    return { ok: false, error: 'This backup contains no data section.' };
  }
  for (const [store, keyField] of Object.entries(DATA_STORES)) {
    const list = obj.data[store];
    if (list === undefined) continue;
    if (!Array.isArray(list)) return { ok: false, error: `The “${store}” section of this backup is damaged.` };
    const seen = new Set();
    for (const rec of list) {
      if (!rec || typeof rec !== 'object' || typeof rec[keyField] !== 'string' || !rec[keyField]) {
        return { ok: false, error: `Some ${store} records in this backup are damaged (missing “${keyField}”).` };
      }
      if (seen.has(rec[keyField])) {
        return { ok: false, error: `The backup contains duplicate ${store} records.` };
      }
      seen.add(rec[keyField]);
    }
  }
  const unknownSections = Object.keys(obj.data).filter((k) => !(k in DATA_STORES));
  return { ok: true, backup: obj, summary: await dataSummary(obj.data), unknownSections };
}

// mode: 'replace' (wipe and restore) or 'merge' (add records that don't exist yet; keep mine on clashes).
export async function applyImport(backup, mode) {
  const current = await readAllData();
  const currentVersion = await getStoredSchemaVersion();
  await saveSnapshot(current, currentVersion, mode === 'replace' ? 'Before import (replace)' : 'Before import (merge)');

  const incoming = migrateData(backup.data, backup.schemaVersion);
  let result;
  let added = 0;

  if (mode === 'replace') {
    result = incoming;
    // Keep the most recent "last backup" date of the two.
    const curApp = current.settings.find((s) => s.key === 'app');
    const newApp = result.settings.find((s) => s.key === 'app');
    if (curApp && newApp && curApp.lastBackupAt && (!newApp.lastBackupAt || curApp.lastBackupAt > newApp.lastBackupAt)) {
      newApp.lastBackupAt = curApp.lastBackupAt;
    }
    added = ['exercises', 'templates', 'sessions', 'bodyweight', 'runs'].reduce((n, s) => n + (result[s] || []).length, 0);
  } else if (mode === 'merge') {
    result = structuredClone(current);
    for (const store of Object.keys(DATA_STORES)) {
      const existing = new Set(result[store].map((r) => keyOf(store, r)));
      for (const rec of incoming[store]) {
        if (!existing.has(keyOf(store, rec))) {
          result[store].push(rec);
          if (store !== 'settings') added++;
        }
      }
    }
    // Running records typed in by hand live in settings: add the distances missing here.
    const curApp = result.settings.find((s) => s.key === 'app');
    const newApp = incoming.settings.find((s) => s.key === 'app');
    if (curApp && newApp?.runRecords) curApp.runRecords = { ...newApp.runRecords, ...curApp.runRecords };
  } else {
    throw new Error('Unknown import mode');
  }

  await writeAllData(result, SCHEMA_VERSION);
  return { added };
}
