/* =========================================================================
   settings-screen.js — settings saved on this device.

   Sections:
     Voice notes   how many recordings are kept on this device; delete old
                   recordings (the notes' text is always kept)
     Gemini        API key placeholder (stored on this device only, never in
                   the code). Not used yet: Gemini is only added if testing
                   shows Apple dictation is not good enough.
     Device        link to the device check / voice test page
   The rest (reminder time, backup, export) comes in later steps.
   ========================================================================= */

import * as repo from '../storage/repository.js';
import { esc } from '../ui/question-view.js';
import { APP_CONFIG } from '../config/app-config.js';

let root = null;
let T = null; // screen state

export function render(container) {
  root = container;
  T = { stats: null, confirmDays: null, confirmCount: 0, message: '', geminiKey: '', keySaved: false, error: null };
  root.onclick = onClick;
  root.oninput = onInput;
  root.innerHTML = '<div class="settings-screen"><header class="screen-header"><h1>Settings</h1></header><p class="placeholder">Loading…</p></div>';
  run(async () => {
    T.geminiKey = await repo.getSetting('gemini_api_key', '');
    await refreshStats();
  });
}

let chain = Promise.resolve();
function run(action) {
  chain = chain
    .then(action)
    .catch((err) => { console.error(err); T.error = String(err && err.message || err); })
    .then(draw);
}

async function refreshStats() {
  T.stats = await repo.recordingStats(0);
}

const choiceLabel = (days) => (days === 0 ? 'All recordings' : `Older than ${days} days`);

export function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el || !root.contains(el)) return;
  switch (el.dataset.action) {
    case 'cleanup-choose':
      return run(async () => {
        const days = Number(el.dataset.days);
        const { count } = await repo.recordingStats(days);
        T.message = '';
        if (!count) { T.message = `No recordings ${days === 0 ? 'on this device' : `older than ${days} days`}.`; return; }
        T.confirmDays = days;
        T.confirmCount = count;
      });
    case 'cleanup-confirm':
      return run(async () => {
        const { count, bytes } = await repo.deleteRecordingsOlderThan(T.confirmDays);
        T.confirmDays = null;
        T.message = `Deleted ${count} recording${count === 1 ? '' : 's'} (${formatBytes(bytes)}). The notes' text is kept.`;
        await refreshStats();
      });
    case 'cleanup-cancel': return run(() => { T.confirmDays = null; });
    case 'key-save':
      return run(async () => {
        const value = (root.querySelector('#gemini-key')?.value || '').trim();
        await repo.setSetting('gemini_api_key', value);
        T.geminiKey = value;
        T.keySaved = true;
      });
    case 'dismiss-error': return run(() => { T.error = null; });
    default:
  }
}

function onInput(e) {
  if (e.target.id === 'gemini-key') T.keySaved = false;
}

function draw() {
  if (!root || !root.querySelector(':scope > .settings-screen')) return; // user switched tab
  const error = T.error ? `<div class="error-box">${esc(T.error)}
    <button type="button" class="link-btn small" data-action="dismiss-error">OK</button></div>` : '';
  const s = T.stats || { count: 0, bytes: 0 };

  const cleanup = T.confirmDays !== null ? `
      <div class="confirm-box">
        <p>Delete ${T.confirmCount} recording${T.confirmCount === 1 ? '' : 's'} (${esc(choiceLabel(T.confirmDays).toLowerCase())}) from this device?
          The notes' text is kept.</p>
        <div class="actions row">
          <button type="button" class="btn danger" data-action="cleanup-confirm">Delete recordings</button>
          <button type="button" class="btn" data-action="cleanup-cancel">Cancel</button>
        </div>
      </div>` : `
      <p class="hint">Delete old recordings:</p>
      <div class="chips">${APP_CONFIG.recordingCleanupChoices.map((d) =>
        `<button type="button" class="chip" data-action="cleanup-choose" data-days="${d}">${esc(choiceLabel(d))}</button>`).join('')}
      </div>`;

  root.innerHTML = `
    <div class="settings-screen">
      <header class="screen-header"><h1>Settings</h1></header>
      ${error}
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
