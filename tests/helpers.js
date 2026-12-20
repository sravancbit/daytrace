/* =========================================================================
   helpers.js — shared tools for the DayTrace tests.

   The app is loaded inside an iframe (phone-sized) in TEST MODE:
     index.html?db=test&now=2026-12-20T10:00
   Test mode uses a separate database ("daytrace-test") so real data on
   the device is never touched, and fixes the clock so time-of-day rules
   (morning/evening) can be tested.
   ========================================================================= */

export const APP_URL = '../index.html';
export const APP_DB = 'daytrace-test';
export const frame = document.getElementById('app');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// JSON with object keys sorted, so {a,b} equals {b,a} (array order still matters)
function canonical(v) {
  return JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
}

export function assertEq(actual, expected, what) {
  const a = canonical(actual), e = canonical(expected);
  if (a !== e) throw new Error(`${what}: expected ${e}, got ${a}`);
}

// JS errors raised inside the app frame are collected here
export let appErrors = [];

export const doc = () => frame.contentDocument;
export const $ = (sel) => doc().querySelector(sel);
export const $$ = (sel) => [...doc().querySelectorAll(sel)];
export const screenTitle = () => $('#screen h1')?.textContent.trim();
export const activeTabs = () => $$('.tab.active').map((t) => t.dataset.route);

/** Wait until fn() is truthy (or fail after timeoutMs) */
export async function waitFor(fn, what = 'condition', timeoutMs = 3000) {
  const start = Date.now();
  for (;;) {
    let v;
    try { v = fn(); } catch { v = false; }
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await sleep(40);
  }
}

function deleteDb(name) {
  return new Promise((resolve) => {
    const r = indexedDB.deleteDatabase(name);
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
}

/** Unload the app and wipe its test database */
export async function resetAppDb() {
  await new Promise((resolve) => { frame.onload = resolve; frame.src = 'about:blank'; });
  await deleteDb(APP_DB);
}

/**
 * Load the app in the iframe.
 *   hash   e.g. '#calendar'
 *   now    fixed clock, e.g. '2026-12-20T19:00'
 *   fresh  wipe the test database first (default true)
 */
export async function loadApp(hash = '', { now = '2026-12-20T10:00', fresh = true } = {}) {
  if (fresh) await resetAppDb();
  appErrors = [];
  await new Promise((resolve) => {
    frame.onload = resolve;
    frame.src = `${APP_URL}?db=test&now=${encodeURIComponent(now)}&t=${Date.now()}${hash}`;
  });
  const win = frame.contentWindow;
  win.addEventListener('error', (e) => appErrors.push(e.message));
  win.addEventListener('unhandledrejection', (e) => appErrors.push(String(e.reason)));
  await waitFor(() => $('#screen h1'), 'screen to draw');
  if (!hash || hash === '#log') await waitFor(() => $('.log-screen[data-view]'), 'log screen to load data');
  return win;
}

export async function clickTab(route) {
  $(`.tab[data-route="${route}"]`).click();
  await sleep(150);
}

export async function fetchOk(path) {
  const res = await fetch(path, { cache: 'no-store' });
  assert(res.ok, `${path} → HTTP ${res.status}`);
  return res;
}

// ---------- Log screen helpers --------------------------------------------

const enc = (v) => encodeURIComponent(JSON.stringify(v));

/** Keys of the main questions on screen (not follow-ups) */
export const questionKeys = () => $$('#screen section.q:not(.followup)').map((s) => s.dataset.key);
export const followUpKeys = () => $$('#screen section.q.followup').map((s) => s.dataset.key);
export const view = () => $('.log-screen')?.dataset.view;
export const pagerText = () => $('.pager-count')?.textContent.trim();

/** Tap an answer tile/chip: tap('focus', 'locked_in') */
export async function tap(key, value, wait = 120) {
  const btn = $(`button[data-action="answer"][data-key="${key}"][data-value="${enc(value)}"]`);
  assert(btn, `no answer button for ${key} = ${JSON.stringify(value)}`);
  btn.click();
  await sleep(wait);
}

/** Tap any data-action button (optionally for one question) */
export async function act(action, key = null, wait = 120) {
  const sel = key ? `[data-action="${action}"][data-key="${key}"]` : `[data-action="${action}"]`;
  const btn = $(sel);
  assert(btn, `no button ${sel}`);
  btn.click();
  await sleep(wait);
}

/** Tap a time-picker tile by action + value */
export async function tapValue(action, value, wait = 120) {
  const btn = $(`[data-action="${action}"][data-value="${value}"]`);
  assert(btn, `no button ${action}=${value}`);
  btn.click();
  await sleep(wait);
}

export const isSelected = (key, value) =>
  $(`button[data-action="answer"][data-key="${key}"][data-value="${enc(value)}"]`)?.classList.contains('selected');

/** Wait until the auto-advance to the next screen/view has happened */
export const settle = () => sleep(600);

/** Read every record of a store in the app's test database */
export function readStore(store, dbName = APP_DB) {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(dbName);
    r.onsuccess = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains(store)) { db.close(); resolve([]); return; }
      const g = db.transaction(store).objectStore(store).getAll();
      g.onsuccess = () => { db.close(); resolve(g.result); };
      g.onerror = () => { db.close(); reject(g.error); };
    };
    r.onerror = () => reject(r.error);
  });
}

/** Live (not deleted) answers in the app's test database */
export async function liveAnswers() {
  return (await readStore('answers')).filter((a) => !a.deleted);
}
