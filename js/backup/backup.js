/* =========================================================================
   backup.js — automatic backup of everything saved on this device.

   How it works (PROJECT_SPEC.md "Backup" + "Step 3c decisions"):
   - Data is always saved on the device first. A moment after any change,
     the backup sends what changed (and retries later if that fails).
   - "What changed" = records whose content differs from what was last
     backed up (a fingerprint per record is kept in the "backup" store),
     recordings not uploaded yet, and days whose day file needs rewriting.
   - First connect sends everything already on the device.
   - Runs while the app is open: after changes, on start, when the phone
     comes back online, and when the app is reopened. (iPhone does not let
     web apps run in the background.)
   - Status (last success, error, failing since) is kept for Settings and
     for the Log screen warning (shown after a day of failures).

   Where the data goes is decided by the provider (apps-script-provider.js).
   ========================================================================= */

import * as db from '../storage/db.js';
import * as repo from '../storage/repository.js';
import { now } from '../logic/time.js';
import { createAppsScriptProvider } from './apps-script-provider.js';
import { ROW_BUILDERS, audioFileName, dayFileContent } from './rows.js';

const BATCH_SIZE = 100;        // rows per request
const CHANGE_DELAY_MS = 1500;  // wait for a burst of taps to finish
export const WARN_AFTER_HOURS = 24;

// Stores whose changes are backed up (meta/backup changes never trigger a backup)
const DATA_STORES = ['entries', 'answers', 'notes'];

// ---------- settings -------------------------------------------------------

export async function getConfig() {
  return {
    url: await repo.getSetting('backup_url', ''),
    password: await repo.getSetting('backup_password', ''),
  };
}

export async function isConfigured() {
  const c = await getConfig();
  return !!(c.url && c.password);
}

function providerFor(config) {
  return createAppsScriptProvider(config);
}

/**
 * Check the address + password with the script, then save them and start
 * backing up everything. Returns { sheetUrl }. Throws with a readable message.
 */
export async function connect(url, password) {
  url = (url || '').trim();
  password = (password || '').trim();
  if (!/^https:\/\/\S+$/.test(url)) throw new Error('Paste the script\'s web app address (it starts with https://).');
  if (password.length < 12) throw new Error('The password must be at least 12 characters.');
  const reply = await providerFor({ url, password }).ping();
  const old = await getConfig();
  if (old.url !== url) await db.clear('backup'); // a different destination: send everything again
  await repo.setSetting('backup_url', url);
  await repo.setSetting('backup_password', password);
  await repo.setSetting('backup_sheet_url', reply.sheetUrl || '');
  scheduleSync(0);
  return { sheetUrl: reply.sheetUrl || '' };
}

/** Stop backing up from this device (nothing in Drive is touched) */
export async function disconnect() {
  await repo.setSetting('backup_url', '');
  await repo.setSetting('backup_password', '');
  await repo.setSetting('backup_sheet_url', '');
  await db.clear('backup');
}

/**
 * Save one report file to Drive (daytrace/reports/<name>).
 * Throws if Settings → Backup isn't set up.
 */
export async function saveReportFile(name, content) {
  const config = await getConfig();
  if (!config.url || !config.password) throw new Error('Backup is not turned on (Settings → Backup)');
  return providerFor(config).saveReportFile(name, content);
}

// ---------- bookkeeping ----------------------------------------------------

/** Short fingerprint of a record (FNV-1a), to notice any change */
export function fingerprint(record) {
  const s = JSON.stringify(record);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36) + ':' + s.length;
}

const recKey = (store, id) => `rec:${store}:${id}`;
const audioKey = (id) => `audio:${id}`;

async function marks() {
  const map = new Map();
  for (const m of await db.getAll('backup')) map.set(m.key, m);
  return map;
}

async function pendingDays() {
  return new Set(((await db.get('backup', 'days')) || {}).days || []);
}
async function savePendingDays(days) {
  await db.put('backup', { key: 'days', days: [...days].sort() });
}

/** Everything not backed up yet: { records: [{ store, rec }], audio: [...], days: Set } */
export async function pendingWork() {
  const m = await marks();
  const records = [];
  for (const store of DATA_STORES) {
    for (const rec of await db.getAll(store)) {
      const mark = m.get(recKey(store, rec.id));
      if (!mark || mark.fp !== fingerprint(rec)) records.push({ store, rec });
    }
  }
  const audio = (await db.getAll('audio')).filter((a) => !m.has(audioKey(a.id)));
  return { records, audio, days: await pendingDays() };
}

/** Ids of recordings that are safely in Drive */
export async function backedUpAudioIds() {
  const ids = new Set();
  for (const key of (await marks()).keys()) if (key.startsWith('audio:')) ids.add(key.slice(6));
  return ids;
}

// ---------- status ---------------------------------------------------------

async function getStatusRecord() {
  return (await db.get('backup', 'status')) || { key: 'status' };
}

/**
 * { configured, lastOkAt, lastError, lastErrorAt, failingSince, waiting, sheetUrl, running }
 * (times are epoch ms)
 */
export async function getStatus() {
  const s = await getStatusRecord();
  const configured = await isConfigured();
  let waiting = 0;
  if (configured) {
    const w = await pendingWork();
    waiting = w.records.length + w.audio.length;
  }
  return {
    configured, waiting, running: !!running,
    lastOkAt: s.lastOkAt || null, lastError: s.lastError || null, lastErrorAt: s.lastErrorAt || null,
    failingSince: s.failingSince || null,
    sheetUrl: await repo.getSetting('backup_sheet_url', ''),
  };
}

/** The time backup started failing, if that is more than a day ago (else null) */
export async function failingTooLong() {
  if (!(await isConfigured())) return null;
  const s = await getStatusRecord();
  if (!s.failingSince) return null;
  return now().getTime() - s.failingSince > WARN_AFTER_HOURS * 3600000 ? s.failingSince : null;
}

// ---------- running a backup -----------------------------------------------

let running = null; // the backup in progress (a Promise)
let again = false;  // another change arrived while it was running
let timer = null;

/** Back up a moment from now (several quick changes → one backup) */
export function scheduleSync(delayMs = CHANGE_DELAY_MS) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    // A change arrived during a backup: run once more when that one ends
    if (running) { again = true; return; }
    syncNow().catch(() => {});
  }, delayMs);
}

/** Cancel a scheduled backup and wait for one in progress (used by tests) */
export async function settle() {
  do {
    clearTimeout(timer);
    timer = null;
    again = false;
    if (running) await running.catch(() => {});
  } while (running || timer);
}

/** Back up everything that is waiting. Returns { ok, sent, error } */
export function syncNow() {
  if (running) return running; // already backing up: wait for it
  clearTimeout(timer); // this backup covers anything scheduled so far
  timer = null;
  running = runSync().finally(() => {
    running = null;
    if (again) { again = false; scheduleSync(0); }
  });
  return running;
}

async function runSync() {
  const config = await getConfig();
  if (!config.url || !config.password) return { ok: false, skipped: true };
  const provider = providerFor(config);
  const status = await getStatusRecord();
  let sent = 0;
  try {
    const work = await pendingWork();

    // 1. Rows (the days they belong to get their day file rewritten)
    if (work.records.length) {
      const days = work.days;
      for (const { rec } of work.records) if (rec.day) days.add(rec.day);
      await savePendingDays(days);
      for (let i = 0; i < work.records.length; i += BATCH_SIZE) {
        const batch = work.records.slice(i, i + BATCH_SIZE);
        await provider.upsert(batch.map(({ store, rec }) => ({ store, row: ROW_BUILDERS[store](rec) })));
        for (const { store, rec } of batch) {
          await db.put('backup', { key: recKey(store, rec.id), fp: fingerprint(rec), at: now().getTime() });
        }
        sent += batch.length;
      }
    }

    // 2. Recordings, one per request, into their day folder
    for (const a of work.audio) {
      const note = await repo.getNote(a.note_id);
      if (!note) continue;
      const fileName = audioFileName(note, a.mime);
      const reply = await provider.uploadAudio({
        note_id: note.id, day: note.day, file_name: fileName, mime: a.mime,
        base64: await blobToBase64(a.blob), description: note.text,
      });
      await db.put('backup', { key: audioKey(a.id), fileId: reply.fileId || '', fileName, at: now().getTime() });
      sent++;
    }

    // 3. Day files
    const days = await pendingDays();
    for (const day of [...days]) {
      await provider.writeDayFile(day, dayFileContent(day, await repo.getDay(day)));
      days.delete(day);
      await savePendingDays(days);
    }

    await db.put('backup', { ...status, key: 'status', lastOkAt: now().getTime(), lastError: null, lastErrorAt: null, failingSince: null });
    return { ok: true, sent };
  } catch (err) {
    const t = now().getTime();
    await db.put('backup', {
      ...status, key: 'status', lastError: String(err && err.message || err), lastErrorAt: t,
      failingSince: status.failingSince || t,
    });
    return { ok: false, sent, error: String(err && err.message || err) };
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

// ---------- automatic triggers ---------------------------------------------

let started = false;

/** Called once by app.js: back up after changes, on start, online, and reopen */
export function startAutoBackup() {
  if (started) return;
  started = true;
  db.onWrite((store) => { if (DATA_STORES.includes(store) || store === 'audio') scheduleSync(); });
  window.addEventListener('online', () => scheduleSync(500));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleSync(500); });
  scheduleSync(2000);
}
