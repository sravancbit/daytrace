/* =========================================================================
   settings-screen.js — settings saved on this device.

   Sections:
     Backup        Google Drive backup through the owner's Apps Script:
                   set up (password → script → web address → Connect),
                   then status "Last backed up … · N waiting", Back up now,
                   Open sheet, Disconnect
     Voice notes   recordings kept on this device; delete old recordings.
                   Only recordings already backed up are deleted; the
                   notes' text is always kept.
     Gemini        API key placeholder (stored on this device only). Not
                   used yet.
     Device        link to the device check / voice test page
   The rest (reminder time, export, restore) comes in later steps.
   ========================================================================= */

import * as repo from '../storage/repository.js';
import * as backup from '../backup/backup.js';
import { generatePassword } from '../backup/password.js';
import { esc } from '../ui/question-view.js';
import { now } from '../logic/time.js';
import { APP_CONFIG } from '../config/app-config.js';

const SETUP_GUIDE_URL = 'https://github.com/sravancbit/daytrace/blob/main/apps-script/SETUP.md';
const STATUS_REFRESH_MS = 4000;

let root = null;
let T = null; // screen state
let refreshTimer = null;

export function render(container) {
  root = container;
  T = {
    stats: null, confirmDays: null, confirmCount: 0, keptCount: 0, message: '',
    geminiKey: '', keySaved: false, error: null,
    backup: null,            // status from backup.getStatus()
    draftPassword: '', draftUrl: '', connecting: false, backupMessage: '', confirmDisconnect: false,
  };
  root.onclick = onClick;
  root.oninput = onInput;
  root.innerHTML = '<div class="settings-screen"><header class="screen-header"><h1>Settings</h1></header><p class="placeholder">Loading…</p></div>';
  run(async () => {
    T.geminiKey = await repo.getSetting('gemini_api_key', '');
    T.draftPassword = await repo.getSetting('backup_password_draft', '');
    if (!T.draftPassword) {
      T.draftPassword = generatePassword();
      await repo.setSetting('backup_password_draft', T.draftPassword);
    }
    await refresh();
  });
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    if (!root.querySelector(':scope > .settings-screen')) return;
    // Don't redraw while the user is typing in a box
    if (root.contains(document.activeElement) && document.activeElement.matches('input')) return;
    run(refresh);
  }, STATUS_REFRESH_MS);
}

/** Called by app.js when another tab is opened */
export function leave() {
  clearInterval(refreshTimer);
  refreshTimer = null;
}

let chain = Promise.resolve();
function run(action) {
  chain = chain
    .then(action)
    .catch((err) => { console.error(err); T.error = String(err && err.message || err); })
    .then(draw);
}

async function refresh() {
  T.stats = await repo.recordingStats(0);
  T.backup = await backup.getStatus();
}

const choiceLabel = (days) => (days === 0 ? 'All recordings' : `Older than ${days} days`);

export function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 90 000 ms ago → "1 min ago" */
export function timeAgo(ms) {
  const mins = Math.floor((now().getTime() - ms) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// ---------- actions -------------------------------------------------------

async function chooseCleanup(days) {
  T.message = '';
  const backed = await backup.backedUpAudioIds();
  const all = (await repo.recordingStats(days)).count;
  const safe = (await repo.recordingStats(days, (a) => backed.has(a.id))).count;
  const where = days === 0 ? 'on this device' : `older than ${days} days`;
  if (!all) { T.message = `No recordings ${where}.`; return; }
  if (!safe) {
    T.message = `${all} recording${all === 1 ? '' : 's'} ${where} ${all === 1 ? "isn't" : "aren't"} backed up yet, so nothing was deleted.`;
    return;
  }
  T.confirmDays = days;
  T.confirmCount = safe;
  T.keptCount = all - safe;
}

async function confirmCleanup() {
  const backed = await backup.backedUpAudioIds();
  const { count, bytes } = await repo.deleteRecordingsOlderThan(T.confirmDays, (a) => backed.has(a.id));
  T.message = `Deleted ${count} recording${count === 1 ? '' : 's'} (${formatBytes(bytes)}) from this phone. `
    + 'Copies in Google Drive and the notes\' text are kept.'
    + (T.keptCount ? ` ${T.keptCount} not yet backed up ${T.keptCount === 1 ? 'was' : 'were'} kept.` : '');
  T.confirmDays = null;
  await refresh();
}

async function connectBackup() {
  T.backupMessage = '';
  T.connecting = true;
  draw();
  try {
    await backup.connect(T.draftUrl, T.draftPassword);
    T.backupMessage = 'Connected. Backing up everything on this phone…';
    await backup.syncNow();
  } catch (err) {
    T.backupMessage = `Could not connect: ${err.message || err}`;
  } finally {
    T.connecting = false;
  }
  await refresh();
  if (T.backup.configured && !T.backup.lastError) T.backupMessage = 'Connected and backed up.';
}

async function backupNow() {
  T.backupMessage = '';
  const r = await backup.syncNow();
  await refresh();
  if (r && r.ok) T.backupMessage = r.sent ? `Backed up ${r.sent} item${r.sent === 1 ? '' : 's'}.` : 'Everything is already backed up.';
}

// ---------- taps ----------------------------------------------------------

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el || !root.contains(el)) return;
  switch (el.dataset.action) {
    case 'cleanup-choose': return run(() => chooseCleanup(Number(el.dataset.days)));
    case 'cleanup-confirm': return run(confirmCleanup);
    case 'cleanup-cancel': return run(() => { T.confirmDays = null; });
    case 'key-save':
      return run(async () => {
        const value = (root.querySelector('#gemini-key')?.value || '').trim();
        await repo.setSetting('gemini_api_key', value);
        T.geminiKey = value;
        T.keySaved = true;
      });
    case 'pw-new':
      return run(async () => {
        T.draftPassword = generatePassword();
        await repo.setSetting('backup_password_draft', T.draftPassword);
      });
    case 'pw-copy':
      return run(async () => {
        try { await navigator.clipboard.writeText(T.draftPassword); T.backupMessage = 'Password copied.'; }
        catch (err) { T.backupMessage = 'Could not copy: select the password and copy it by hand.'; }
      });
    case 'backup-connect': return run(connectBackup);
    case 'backup-now': return run(backupNow);
    case 'backup-disconnect': return run(() => { T.confirmDisconnect = true; });
    case 'backup-disconnect-cancel': return run(() => { T.confirmDisconnect = false; });
    case 'backup-disconnect-confirm':
      return run(async () => {
        await backup.disconnect();
        T.confirmDisconnect = false;
        T.backupMessage = 'Backup turned off on this phone. Nothing in Google Drive was changed.';
        await refresh();
      });
    case 'dismiss-error': return run(() => { T.error = null; });
    default:
  }
}

function onInput(e) {
  if (e.target.id === 'gemini-key') T.keySaved = false;
  if (e.target.id === 'backup-url') T.draftUrl = e.target.value;
}

// ---------- drawing -------------------------------------------------------

function drawBackup() {
  const b = T.backup || { configured: false };
  const msg = T.backupMessage ? `<p class="notice">${esc(T.backupMessage)}</p>` : '';
  if (!b.configured) {
    return `
      <p class="hint">Not set up yet. Everything stays on this phone until you connect your Google Drive.</p>
      <ol class="setup-steps">
        <li>Password (you'll type it into the script in step 2):
          <p id="backup-password" class="pw mono" aria-label="Backup password">${esc(T.draftPassword)}</p>
          <div class="actions row pw-actions">
            <button type="button" class="btn" data-action="pw-copy">Copy</button>
            <button type="button" class="link-btn small" data-action="pw-new">Make a new password</button>
          </div>
        </li>
        <li>Set up the script in your Google account (about 10 minutes, easiest on a computer):
          <a href="${SETUP_GUIDE_URL}" target="_blank" rel="noopener">open the setup guide</a>.</li>
        <li>Paste the script's web app address here:
          <input id="backup-url" class="text-input" type="url" inputmode="url" autocomplete="off" spellcheck="false"
            placeholder="https://script.google.com/macros/s/…/exec" value="${esc(T.draftUrl)}">
        </li>
      </ol>
      <button type="button" class="btn primary" data-action="backup-connect" ${T.connecting ? 'disabled' : ''}>
        ${T.connecting ? 'Connecting…' : 'Connect'}</button>
      ${msg}`;
  }
  let state;
  if (b.running) state = 'Backing up…';
  else if (b.lastError) {
    state = `<span class="warn-text">Last attempt failed: ${esc(b.lastError)}</span>`
      + (b.failingSince ? `<br><span class="hint">Not working since ${esc(timeAgo(b.failingSince))}.</span>` : '');
  } else state = b.lastOkAt ? `Last backed up: ${esc(timeAgo(b.lastOkAt))}` : 'Not backed up yet';
  const disconnect = T.confirmDisconnect ? `
      <div class="confirm-box">
        <p>Turn off backup on this phone? Nothing in Google Drive is deleted.</p>
        <div class="actions row">
          <button type="button" class="btn danger" data-action="backup-disconnect-confirm">Turn off</button>
          <button type="button" class="btn" data-action="backup-disconnect-cancel">Cancel</button>
        </div>
      </div>`
    : '<button type="button" class="link-btn small" data-action="backup-disconnect">Turn off backup</button>';
  return `
    <p class="backup-state">${state} · <strong>${b.waiting}</strong> waiting</p>
    <div class="actions row">
      <button type="button" class="btn" data-action="backup-now">Back up now</button>
      ${b.sheetUrl ? `<a class="btn" href="${esc(b.sheetUrl)}" target="_blank" rel="noopener">Open sheet</a>` : ''}
    </div>
    ${msg}
    ${disconnect}`;
}

function draw() {
  if (!root || !root.querySelector(':scope > .settings-screen')) return; // user switched tab
  const error = T.error ? `<div class="error-box">${esc(T.error)}
    <button type="button" class="link-btn small" data-action="dismiss-error">OK</button></div>` : '';
  const s = T.stats || { count: 0, bytes: 0 };

  const cleanup = T.confirmDays !== null ? `
      <div class="confirm-box">
        <p>Delete ${T.confirmCount} backed-up recording${T.confirmCount === 1 ? '' : 's'} (${esc(choiceLabel(T.confirmDays).toLowerCase())}) from this phone?
          Copies in Google Drive and the notes' text are kept.
          ${T.keptCount ? `${T.keptCount} not yet backed up will be kept.` : ''}</p>
        <div class="actions row">
          <button type="button" class="btn danger" data-action="cleanup-confirm">Delete recordings</button>
          <button type="button" class="btn" data-action="cleanup-cancel">Cancel</button>
        </div>
      </div>` : `
      <p class="hint">Delete old recordings from this phone (only ones already backed up):</p>
      <div class="chips">${APP_CONFIG.recordingCleanupChoices.map((d) =>
        `<button type="button" class="chip" data-action="cleanup-choose" data-days="${d}">${esc(choiceLabel(d))}</button>`).join('')}
      </div>`;

  root.innerHTML = `
    <div class="settings-screen">
      <header class="screen-header"><h1>Settings</h1></header>
      ${error}
      <section class="settings-section" aria-labelledby="set-backup">
        <h2 class="section-title" id="set-backup">Backup to Google Drive</h2>
        ${drawBackup()}
      </section>

      <section class="settings-section" aria-labelledby="set-voice">
        <h2 class="section-title" id="set-voice">Voice notes</h2>
        <p class="rec-stats">Recordings on this device: <strong>${s.count}</strong> · ${esc(formatBytes(s.bytes))}</p>
        ${cleanup}
        ${T.message ? `<p class="notice">${esc(T.message)}</p>` : ''}
      </section>

      <section class="settings-section" aria-labelledby="set-gemini">
        <h2 class="section-title" id="set-gemini">Gemini (not used yet)</h2>
        <p class="hint">Optional speech-to-text backup. Paste a free Gemini API key here only if
          we decide to use it. It is saved on this device only.</p>
        <label class="visually-hidden" for="gemini-key">Gemini API key</label>
        <div class="key-row">
          <input id="gemini-key" class="text-input" type="password" autocomplete="off" spellcheck="false"
            placeholder="Gemini API key" value="${esc(T.geminiKey)}">
          <button type="button" class="btn" data-action="key-save">Save</button>
        </div>
        ${T.keySaved ? `<p class="notice">${T.geminiKey ? 'Key saved on this device.' : 'Key removed.'}</p>` : ''}
      </section>

      <section class="settings-section" aria-labelledby="set-device">
        <h2 class="section-title" id="set-device">Device</h2>
        <a class="btn" href="check.html">Device check &amp; voice test</a>
      </section>
    </div>`;
}
