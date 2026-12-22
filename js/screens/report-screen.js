/* =========================================================================
   report-screen.js — the Report tab (medication report).

   One click: "Create report" reads the logged days, calculates the trends
   (js/report/analysis.js) and shows two views:
     Doctor sheet   bullet talking points in the owner's order
     My analysis    day strips, time of day, notes (the baseline)
   It saves a snapshot on this device and a copy to Drive (daytrace/reports/)
   when backup is on.

   Optional AI step (copy/paste, no API key): "Copy for AI" → paste into the
   Gemini or Claude app → paste the reply back → the notes are merged into
   the doctor sheet's sections.

   Decisions: PROJECT_SPEC.md → "Medication report".
   ========================================================================= */

import { analyse } from '../report/analysis.js';
import { buildDoctorSheet } from '../report/doctor-sheet.js';
import { buildPrompt, parseReply } from '../report/ai-prompt.js';
import * as data from '../report/report-data.js';
import * as backup from '../backup/backup.js';
import { renderDoctorSheet, renderAnalysis, standaloneHtml } from '../ui/report-view.js';
import { esc } from '../ui/question-view.js';
import { now, dayKey } from '../logic/time.js';

let root = null;
let R = null; // screen state

export function render(container) {
  root = container;
  R = {
    from: '', to: '', id: null, view: 'doctor',
    analysis: null, sheet: null,
    include: [], aiText: '', ai: null, replyDraft: '', prompt: '', copied: false,
    questionsText: '', message: '', aiMessage: '', driveMessage: '', busy: false, error: null,
  };
  root.onclick = onClick;
  root.oninput = onInput;
  root.onchange = onChange;
  root.innerHTML = '<div class="report-screen"><header class="screen-header"><h1>Report</h1></header><p class="placeholder">Loading…</p></div>';
  run(async () => {
    R.questionsText = await data.getQuestions();
    const last = await data.getLast();
    if (last) {
      Object.assign(R, { id: last.id, from: last.from, to: last.to, include: last.include || [], aiText: last.aiText || '' });
      if (R.aiText) { try { R.ai = parseReply(R.aiText); } catch { R.ai = null; } }
      await compute();
    } else {
      R.from = await data.firstLoggedDay();
      R.to = dayKey(now());
    }
  });
}

let chain = Promise.resolve();
function run(action) {
  chain = chain
    .then(action)
    .catch((err) => { console.error(err); R.error = String(err && err.message || err); })
    .then(draw);
}

// ---------- work -----------------------------------------------------------

async function compute() {
  const days = await data.loadDays(R.from, R.to);
  R.analysis = analyse({ from: R.from, to: R.to, days });
  rebuildSheet();
}

function rebuildSheet() {
  if (!R.analysis) return;
  R.sheet = buildDoctorSheet(R.analysis, { ai: R.ai, include: R.include, questions: data.questionList(R.questionsText) });
}

const saveLast = () => data.setLast({ id: R.id, from: R.from, to: R.to, include: R.include, aiText: R.aiText });

async function createReport() {
  R.message = ''; R.aiMessage = ''; R.prompt = ''; R.copied = false;
  if (!R.from || !R.to || R.from > R.to) { R.message = 'Choose a "From" date on or before the "To" date.'; return; }
  R.id = data.newReportId();
  R.aiText = ''; R.ai = null; R.replyDraft = '';
  await compute();
  await data.saveSnapshot(R.id, R.analysis);
  await saveLast();
  R.message = 'Report created.';
  await saveToDrive();
}

/** Copy the report to Drive: daytrace/reports/<id>_… (needs backup turned on) */
async function saveToDrive() {
  if (!(await backup.isConfigured())) {
    R.driveMessage = 'Not saved to Drive: backup is not turned on (Settings → Backup).';
    return;
  }
  R.driveMessage = 'Saving to Drive…';
  draw();
  try {
    const files = [
      [`${R.id}_doctor-sheet.html`, standaloneHtml('DayTrace – doctor sheet', renderDoctorSheet(R.sheet))],
      [`${R.id}_my-analysis.html`, standaloneHtml('DayTrace – my analysis', renderAnalysis(R.analysis, R.include))],
      [`${R.id}_report-data.json`, JSON.stringify({ analysis: R.analysis, sheet: R.sheet, include: R.include }, null, 1)],
    ];
    if (R.aiText) files.push([`${R.id}_ai-reply.txt`, R.aiText]);
    for (const [name, content] of files) await backup.saveReportFile(name, content);
    R.driveMessage = `Saved to Drive: daytrace/reports/${R.id}_…`;
  } catch (err) {
    R.driveMessage = `Not saved to Drive: ${err.message || err}`;
  }
}

async function copyPrompt() {
  R.prompt = buildPrompt(R.analysis, R.sheet, data.questionList(R.questionsText));
  R.copied = false;
  try {
    await navigator.clipboard.writeText(R.prompt);
    R.copied = true;
  } catch { /* the text box below lets the owner copy by hand */ }
}

async function useReply() {
  R.aiMessage = '';
  try {
    R.ai = parseReply(R.replyDraft);
  } catch (err) {
    R.aiMessage = err.message;
    return;
  }
  R.aiText = R.replyDraft;
  R.replyDraft = '';
  R.prompt = '';
  rebuildSheet();
  await saveLast();
  R.aiMessage = 'AI reply added to the doctor sheet.';
  await saveToDrive();
}

async function removeReply() {
  R.ai = null; R.aiText = ''; R.aiMessage = 'AI reply removed; notes are listed as written.';
  rebuildSheet();
  await saveLast();
}

async function shareSheet() {
  const html = standaloneHtml('DayTrace – doctor sheet', renderDoctorSheet(R.sheet));
  const file = new File([html], `${R.id}_doctor-sheet.html`, { type: 'text/html' });
  try {
    await navigator.share({ files: [file], title: 'DayTrace – doctor sheet' });
  } catch { /* cancelled */ }
}

// ---------- events ---------------------------------------------------------

function onClick(e) {
  const btn = e.target.closest('[data-action]');
  if (!btn || R.busy) return;
  const a = btn.dataset.action;
  if (a === 'report-create') run(createReport);
  else if (a === 'report-view') { R.view = btn.dataset.view; draw(); window.scrollTo(0, 0); }
  else if (a === 'report-copy') run(copyPrompt);
  else if (a === 'report-use-reply') run(useReply);
  else if (a === 'report-remove-reply') run(removeReply);
  else if (a === 'report-print') window.print();
  else if (a === 'report-share') shareSheet();
  else if (a === 'report-drive') run(saveToDrive);
}

function onInput(e) {
  const f = e.target.dataset.field;
  if (f === 'reply') R.replyDraft = e.target.value;
  if (f === 'questions') { R.questionsText = e.target.value; data.setQuestions(R.questionsText); }
}

function onChange(e) {
  const t = e.target;
  if (t.dataset.field === 'from') R.from = t.value;
  else if (t.dataset.field === 'to') R.to = t.value;
  else if (t.dataset.field === 'questions') run(async () => { rebuildSheet(); });
  else if (t.dataset.action === 'report-include') {
    const id = t.dataset.id;
    R.include = t.checked ? [...new Set([...R.include, id])] : R.include.filter((x) => x !== id);
    run(async () => { rebuildSheet(); await saveLast(); });
  }
}

// ---------- drawing --------------------------------------------------------

function aiPanel() {
  const status = R.ai
    ? `<p class="notice">Using the AI reply for the notes. <button class="link-btn small" data-action="report-remove-reply">Remove AI reply</button></p>` : '';
  const promptBox = R.prompt ? `
      <p class="hint">${R.copied ? 'Copied. Paste it into the Gemini or Claude app.' : 'Select all the text below, copy it, and paste it into the Gemini or Claude app.'}</p>
      <textarea class="note-text report-prompt" readonly rows="6">${esc(R.prompt)}</textarea>` : '';
  return `
    <section class="report-panel no-print">
      <h3>Notes with AI (optional)</h3>
      ${status}
      <ol class="setup-steps">
        <li>Copy the request and paste it into the Gemini or Claude app.
          <div class="actions row"><button class="btn" data-action="report-copy">Copy for AI</button></div>
          ${promptBox}</li>
        <li>Copy the whole reply and paste it here.
          <textarea class="note-text" data-field="reply" rows="5" placeholder="=== HELPED === …">${esc(R.replyDraft)}</textarea>
          <div class="actions row"><button class="btn" data-action="report-use-reply">Use reply</button></div>
          ${R.aiMessage ? `<p class="notice" data-ai-message>${esc(R.aiMessage)}</p>` : ''}</li>
      </ol>
    </section>`;
}

function draw() {
  if (!root || !root.isConnected) return;
  const ready = !!R.analysis;
  const canShare = !!(navigator.canShare && window.File && navigator.canShare({ files: [new File([''], 'x.html', { type: 'text/html' })] }));
  const body = !ready ? '' : `
    <div class="seg no-print" role="tablist">
      <button class="seg-btn${R.view === 'doctor' ? ' active' : ''}" data-action="report-view" data-view="doctor">Doctor sheet</button>
      <button class="seg-btn${R.view === 'analysis' ? ' active' : ''}" data-action="report-view" data-view="analysis">My analysis</button>
    </div>
    ${R.view === 'doctor' ? renderDoctorSheet(R.sheet) : renderAnalysis(R.analysis, R.include)}
    ${R.view === 'doctor' ? `
      <section class="report-panel no-print">
        <h3>My questions</h3>
        <p class="hint">One per line. On the day, check each is still what you want to ask.</p>
        <textarea class="note-text" data-field="questions" rows="4">${esc(R.questionsText)}</textarea>
      </section>
      ${aiPanel()}` : ''}
    <div class="actions row no-print">
      <button class="btn" data-action="report-print">Print / Save PDF</button>
      ${canShare ? '<button class="btn" data-action="report-share">Share</button>' : ''}
      <button class="btn" data-action="report-drive">Save to Drive</button>
    </div>
    ${R.driveMessage ? `<p class="hint no-print" data-drive-message>${esc(R.driveMessage)}</p>` : ''}`;

  root.innerHTML = `
    <div class="report-screen" data-state="${ready ? 'ready' : 'empty'}">
      <header class="screen-header no-print"><h1>Report</h1>
        <p class="sub">${ready ? `Created ${esc(R.id.replace('_', ' ').replace(/-(\d\d)$/, ':$1'))}` : 'Medication effects summary'}</p></header>
      <div class="report-controls no-print">
        <div class="date-row">
          <label>From <input type="date" class="text-input" data-field="from" value="${esc(R.from)}"></label>
          <label>To <input type="date" class="text-input" data-field="to" value="${esc(R.to)}"></label>
        </div>
        <button class="btn primary" data-action="report-create">${ready ? 'Create report again' : 'Create report'}</button>
        ${R.message ? `<p class="hint" data-message>${esc(R.message)}</p>` : ''}
        ${R.error ? `<p class="warn-text">${esc(R.error)}</p>` : ''}
      </div>
      ${body}
    </div>`;
  R.error = null;
}
