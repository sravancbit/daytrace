/* =========================================================================
   calendar-screen.js — pick a day and see / update its check-ins.

   Views:
     day      month grid + day timeline (Check in again, Update answers,
              Not captured yet)
     edit     update ONE check-in: its own answers first, the day's
              skipped questions last; change its time; delete it
     time     time picker — for changing a check-in's time ('entry') or
              choosing the time of a new back-dated check-in ('new')
     delete   confirm deleting a check-in

   Day/timeline logic: js/logic/day-view.js. Drawing: js/ui/*.js.
   Step 7 will add voice date search to this screen.
   ========================================================================= */

import * as repo from '../storage/repository.js';
import { now, dayKey, addDays, parseDayKey, dayHeading, shortDate } from '../logic/time.js';
import { getUnit, followUpsOf, stateOf } from '../logic/questions.js';
import { buildTimeline, notCaptured, editorUnits } from '../logic/day-view.js';
import { renderQuestion, decodeValue, esc } from '../ui/question-view.js';
import { renderTimePicker } from '../ui/time-picker.js';
import { renderTimeline, renderNotCaptured } from '../ui/timeline-view.js';
import { navigate, takeIntent } from '../navigation.js';

let root = null;
let C = null; // screen state

export function render(container) {
  root = container;
  const today = dayKey(now());
  const intent = takeIntent();
  C = {
    day: today, month: today.slice(0, 7),
    view: 'day', expanded: new Set(), expandedHours: new Set(),
    entries: [], answers: [], daysWithEntries: new Set(),
    editEntryId: null, editList: null,
    timeFor: null, picker: null, newMode: 'again', error: null,
  };
  root.onclick = onClick;
  root.onchange = onChange;
  root.innerHTML = '<div class="calendar-screen"><h1 class="visually-hidden">Calendar</h1><p class="placeholder">Loading…</p></div>';
  run(async () => {
    if (intent && intent.editEntry) {
      const entry = await repo.getEntry(intent.editEntry);
      if (entry && !entry.deleted) { C.day = entry.day; C.month = entry.day.slice(0, 7); await reload(); openEditor(entry.id); return; }
    }
    await reload();
  });
}

// ---------- running actions one at a time ---------------------------------

let chain = Promise.resolve();
function run(action) {
  chain = chain
    .then(action)
    .catch((err) => { console.error(err); C.error = String(err && err.message || err); })
    .then(draw);
}

async function reload() {
  const { entries, answers } = await repo.getDay(C.day);
  C.entries = entries;
  C.answers = answers;
  C.daysWithEntries = await repo.getDaysWithEntries();
}

const entryAnswers = () => C.answers.filter((a) => a.entry_id === C.editEntryId);
const editEntry = () => C.entries.find((e) => e.id === C.editEntryId);

async function goToDay(day) {
  C.day = day;
  C.month = day.slice(0, 7);
  C.view = 'day';
  C.expanded = new Set();
  await reload();
}

function openEditor(entryId) {
  C.editEntryId = entryId;
  // Fix the list when the editor opens, so questions don't jump around
  // while you answer (e.g. a skipped one becoming answered).
  C.editList = editorUnits(entryAnswers(), C.answers);
  C.view = 'edit';
}

function openTimePicker(forWhat) {
  C.timeFor = forWhat;
  let base;
  if (forWhat === 'entry') base = new Date(editEntry().time);
  else if (C.day === dayKey(now())) base = now();
  else { base = parseDayKey(C.day); base.setHours(20, 0, 0, 0); } // sensible default for a past day
  C.picker = { day: forWhat === 'entry' ? editEntry().day : C.day, hour: base.getHours(), minute: Math.floor(base.getMinutes() / 15) * 15 };
  C.view = 'time';
}

/** "Check in again" or answering a missing question on the shown day */
function startCheckIn(mode) {
  if (C.day === dayKey(now())) return navigate('log', { mode });
  C.newMode = mode;
  openTimePicker('new');
}

// ---------- updating one check-in -----------------------------------------

/** Tap on an answer while updating a check-in: correct / remove / add */
async function answerInEntry(unit, value) {
  const { answer } = stateOf(unit, entryAnswers());
  if (unit.type === 'multi') {
    const cur = answer ? [...answer.value] : [];
    const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
    if (!answer) await repo.recordAnswerInEntry(C.editEntryId, unit, next);
    else if (next.length) await repo.updateAnswerValue(answer.id, next);
    else await repo.removeAnswer(answer.id);
  } else if (answer) {
    if (JSON.stringify(answer.value) === JSON.stringify(value)) await repo.removeAnswer(answer.id);
    else await repo.updateAnswerValue(answer.id, value);
  } else {
    await repo.recordAnswerInEntry(C.editEntryId, unit, value);
  }
  await reload();
}

async function applyTime() {
  const d = parseDayKey(C.picker.day);
  d.setHours(C.picker.hour, C.picker.minute, 0, 0);
  if (C.timeFor === 'entry') {
    const entry = await repo.setEntryTime(C.editEntryId, d);
    C.day = entry.day;
    C.month = entry.day.slice(0, 7);
    await reload();
    C.view = 'edit';
  } else {
    navigate('log', { mode: C.newMode, day: C.picker.day, time: d });
  }
}

// ---------- taps ----------------------------------------------------------

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el || !root.contains(el)) return;
  const { action, key, entry, day } = el.dataset;

  switch (action) {
    case 'month-prev': case 'month-next':
      return run(() => {
        const [y, m] = C.month.split('-').map(Number);
        const d = new Date(y, m - 1 + (action === 'month-next' ? 1 : -1), 1);
        C.month = dayKey(d).slice(0, 7);
      });
    case 'pick-day': return run(() => goToDay(day));
    case 'day-prev': return run(() => goToDay(addDays(C.day, -1)));
    case 'day-next': return run(() => goToDay(addDays(C.day, 1)));
    case 'toggle-card':
      return run(() => { C.expanded.has(entry) ? C.expanded.delete(entry) : C.expanded.add(entry); });
    case 'edit-entry': return run(() => openEditor(entry));
    case 'check-in-again': return run(() => startCheckIn('again'));
    case 'answer-missing': return run(() => startCheckIn('due'));
    case 'answer': return run(() => answerInEntry(getUnit(key), decodeValue(el.dataset.value)));
    case 'multi-done': return run(() => {});
    case 'toggle-hours':
      return run(() => { C.expandedHours.has(key) ? C.expandedHours.delete(key) : C.expandedHours.add(key); });
    case 'edit-time': return run(() => openTimePicker('entry'));
    case 'edit-delete': return run(() => { C.view = 'delete'; });
    case 'confirm-delete':
      return run(async () => { await repo.deleteEntry(C.editEntryId); C.view = 'day'; await reload(); });
    case 'edit-done': case 'cancel-delete':
      return run(() => { C.view = action === 'cancel-delete' ? 'edit' : 'day'; });
    case 'tp-day': return run(() => { C.picker.day = el.dataset.value; });
    case 'tp-hour': return run(() => { C.picker.hour = Number(el.dataset.value); });
    case 'tp-min': return run(() => { C.picker.minute = Number(el.dataset.value); });
    case 'tp-apply': return run(applyTime);
    case 'tp-now':
      return run(async () => {
        if (C.timeFor === 'entry') { const n = now(); C.picker = { day: dayKey(n), hour: n.getHours(), minute: n.getMinutes() }; await applyTime(); }
        else navigate('log', { mode: C.newMode });
      });
    case 'tp-cancel': return run(() => { C.view = C.timeFor === 'entry' ? 'edit' : 'day'; });
    case 'dismiss-error': return run(() => { C.error = null; });
    default:
  }
}

function onChange(e) {
  if (e.target.dataset.action === 'tp-date' && e.target.value) run(() => { C.picker.day = e.target.value; });
}

// ---------- drawing -------------------------------------------------------

function draw() {
  if (!root || !root.querySelector(':scope > .calendar-screen')) return; // user switched tab
  const error = C.error ? `<div class="error-box">Could not save: ${esc(C.error)}
    <button type="button" class="link-btn small" data-action="dismiss-error">OK</button></div>` : '';
  let body;
  if (C.view === 'edit') body = drawEditor();
  else if (C.view === 'time') body = drawTime();
  else if (C.view === 'delete') body = drawDelete();
  else body = drawDay();
  root.innerHTML = `<div class="calendar-screen" data-view="${C.view}">${error}${body}</div>`;
}

function drawMonth() {
  const today = dayKey(now());
  const [y, m] = C.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday-first weeks
  const title = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="cal-cell empty"></span>');
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${C.month}-${String(d).padStart(2, '0')}`;
    const cls = [key === C.day && 'selected', key === today && 'today', C.daysWithEntries.has(key) && 'has-entries'].filter(Boolean).join(' ');
    cells.push(`<button type="button" class="cal-cell ${cls}" data-action="pick-day" data-day="${key}"
      aria-label="${esc(shortDate(key))}${C.daysWithEntries.has(key) ? ', has check-ins' : ''}">${d}</button>`);
  }
  return `
    <div class="cal-head">
      <button type="button" class="btn icon-btn" data-action="month-prev" aria-label="Previous month">‹</button>
      <span class="cal-title">${esc(title)}</span>
      <button type="button" class="btn icon-btn" data-action="month-next" aria-label="Next month">›</button>
    </div>
    <div class="cal-grid">
      ${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<span class="cal-dow">${d}</span>`).join('')}
      ${cells.join('')}
    </div>`;
}

function drawDay() {
  const today = dayKey(now());
  const cards = buildTimeline(C.entries, C.answers);
  return `
    <header class="screen-header"><h1>Calendar</h1></header>
    ${drawMonth()}
    <div class="day-nav">
      <button type="button" class="btn icon-btn" data-action="day-prev" aria-label="Previous day">‹</button>
      <div class="day-nav-title"><strong>${esc(dayHeading(C.day, today))}</strong>
        <span class="sub">${esc(shortDate(C.day))}</span></div>
      <button type="button" class="btn icon-btn" data-action="day-next" aria-label="Next day">›</button>
    </div>
    <div class="actions row">
      <button type="button" class="btn primary" data-action="check-in-again">Check in again</button>
    </div>
    ${renderTimeline(cards, C.expanded)}
    ${renderNotCaptured(notCaptured(C.answers))}`;
}

/** A question inside the check-in editor, with its follow-ups */
function editorQuestion(unit) {
  const mine = entryAnswers();
  const value = stateOf(unit, mine).answer?.value;
  const dayStatus = stateOf(unit, C.answers).status;
  let html = renderQuestion(unit, {
    value,
    status: value === undefined && (dayStatus === 'skipped' || dayStatus === 'skipped_day') ? dayStatus : undefined,
    expanded: C.expandedHours.has(unit.key),
    showSkip: false,
  });
  if (value !== undefined) {
    for (const f of followUpsOf(unit.key).filter((x) => x.showIf(value))) {
      html += renderQuestion(f, {
        value: stateOf(f, mine).answer?.value,
        expanded: C.expandedHours.has(f.key),
        followUp: true, showSkip: false, multiDone: true,
      });
    }
  }
  return html;
}

function drawEditor() {
  const entry = editEntry();
  if (!entry) { C.view = 'day'; return drawDay(); }
  const { answeredHere, skipped } = C.editList;
  return `
    <header class="screen-header">
      <div><h1>Update check-in</h1>
        <span class="sub">${esc(shortDate(entry.day))} · ${esc(entry.time.slice(11, 16))}</span></div>
      <button type="button" class="link-btn" data-action="edit-done">Done</button>
    </header>
    <p class="hint">Tap to change an answer; tap a selected answer to remove it.</p>
    <div class="actions row">
      <button type="button" class="btn" data-action="edit-time">Change time</button>
      <button type="button" class="btn danger" data-action="edit-delete">Delete check-in</button>
    </div>
    ${answeredHere.map(editorQuestion).join('')}
    ${skipped.length ? `<h2 class="section-title">Skipped today — answer now</h2>${skipped.map(editorQuestion).join('')}` : ''}
    <div class="actions"><button type="button" class="btn primary" data-action="edit-done">Done</button></div>`;
}

function drawTime() {
  const title = C.timeFor === 'entry' ? 'Change check-in time' : 'When was this check-in?';
  return `
    <header class="screen-header"><h1>${title}</h1></header>
    ${renderTimePicker(C.picker, dayKey(now()))}`;
}

function drawDelete() {
  const n = entryAnswers().length;
  return `
    <header class="screen-header"><h1>Delete check-in?</h1></header>
    <p>This removes the check-in at ${esc(editEntry()?.time.slice(11, 16) || '')} and its ${n} answer${n === 1 ? '' : 's'}.</p>
    <div class="actions">
      <button type="button" class="btn danger" data-action="confirm-delete">Delete check-in</button>
      <button type="button" class="btn" data-action="cancel-delete">Cancel</button>
    </div>`;
}
