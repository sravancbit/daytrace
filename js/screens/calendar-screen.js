/* =========================================================================
   calendar-screen.js — pick a day and see / edit what was recorded.

   Day layout (see PROJECT_SPEC.md "Question frequency"):
     Daily tile        once-a-day questions (medication, sleep, wear-off,
                       traits): latest answers, Edit only, no times shown
     Through the day   one card per time the repeatable questions were
                       answered, with the time; Edit on each; Answer again
     Not captured yet

   Views:
     day          month grid + the day
     edit-daily   edit once-a-day answers (skipped ones last)
     edit         edit one repeatable card (its answers first, skipped
                  last); change its time; delete it
     time         time picker: re-time a card ('entry') or choose the
                  time of a new back-dated answer set ('new')
     delete       confirm deleting a card
     note         edit a note: text (auto-saved), ▶ Play, Delete

   Logic: js/logic/day-view.js. Drawing: js/ui/*.js.
   Step 7 will add voice date search to this screen.
   ========================================================================= */

import * as repo from '../storage/repository.js';
import { now, dayKey, addDays, parseDayKey, dayHeading, shortDate } from '../logic/time.js';
import { getUnit, followUpsOf, stateOf, isRepeatable } from '../logic/questions.js';
import {
  dailyTile, throughTheDay, notCaptured, cardEditorUnits, dailyEditorUnits,
} from '../logic/day-view.js';
import { renderNoteEditor, makeAutosave } from '../ui/note-view.js';
import { togglePlay, stopPlaying, isPlaying } from '../ui/audio-player.js';
import { renderQuestion, decodeValue, esc } from '../ui/question-view.js';
import { renderTimePicker } from '../ui/time-picker.js';
import { renderDay } from '../ui/timeline-view.js';
import { navigate, takeIntent } from '../navigation.js';

let root = null;
let C = null; // screen state

export function render(container) {
  root = container;
  const today = dayKey(now());
  const intent = takeIntent() || {};
  C = {
    day: intent.day || today, month: (intent.day || today).slice(0, 7),
    view: 'day', expanded: new Set(), expandedHours: new Set(),
    entries: [], answers: [], notes: [], daysWithEntries: new Set(),
    noteId: null, noteConfirm: false,
    editEntryId: null, editList: null,
    timeFor: null, picker: null, newMode: 'again', error: null,
  };
  root.onclick = onClick;
  root.onchange = onChange;
  root.oninput = onInput;
  root.innerHTML = '<div class="calendar-screen"><h1 class="visually-hidden">Calendar</h1><p class="placeholder">Loading…</p></div>';
  run(async () => {
    if (intent.editEntry) {
      const entry = await repo.getEntry(intent.editEntry);
      if (entry && !entry.deleted) { C.day = entry.day; C.month = entry.day.slice(0, 7); await reload(); openCardEditor(entry.id); return; }
    }
    await reload();
    if (intent.editDaily) openDailyEditor();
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
  const { entries, answers, notes } = await repo.getDay(C.day);
  C.entries = entries;
  C.answers = answers;
  C.notes = notes;
  C.daysWithEntries = await repo.getDaysWithEntries();
}

const cardAnswers = () => C.answers.filter((a) => a.entry_id === C.editEntryId);
const cardEntry = () => C.entries.find((e) => e.id === C.editEntryId);
/** The repeatable answers of the card being edited (never the once-a-day ones) */
const cardRepeatableAnswers = () => cardAnswers().filter((a) => {
  const u = getUnit(a.item ? `${a.category}.${a.item}` : a.category);
  return u && isRepeatable(u);
});

async function goToDay(day) {
  C.day = day;
  C.month = day.slice(0, 7);
  C.view = 'day';
  C.expanded = new Set();
  await reload();
}

// The question lists are fixed when an editor opens, so questions don't
// jump around while you answer (e.g. a skipped one becoming answered).
function openCardEditor(entryId) {
  C.editEntryId = entryId;
  C.editList = cardEditorUnits(cardAnswers(), C.answers);
  C.view = 'edit';
}

function openDailyEditor() {
  C.editList = dailyEditorUnits(C.answers);
  C.view = 'edit-daily';
}

function openTimePicker(forWhat) {
  C.timeFor = forWhat;
  let base;
  if (forWhat === 'entry') base = new Date(cardEntry().time);
  else if (C.day === dayKey(now())) base = now();
  else { base = parseDayKey(C.day); base.setHours(20, 0, 0, 0); } // default for a past day
  C.picker = { day: forWhat === 'entry' ? cardEntry().day : C.day, hour: base.getHours(), minute: Math.floor(base.getMinutes() / 15) * 15 };
  C.view = 'time';
}

/** "Answer again" (or a missing repeatable question) on the shown day */
function startAnswering(mode) {
  if (C.day === dayKey(now())) return navigate('log', { mode });
  C.newMode = mode;
  openTimePicker('new');
}

// ---------- editing -------------------------------------------------------

/** Correct / remove / add one answer. `scope` = the answers it applies to. */
async function applyAnswer(unit, value, scope, addNew) {
  const { answer } = stateOf(unit, scope);
  if (unit.type === 'multi') {
    const cur = answer ? [...answer.value] : [];
    const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
    if (!answer) await addNew(next);
    else if (next.length) await repo.updateAnswerValue(answer.id, next);
    else await repo.removeAnswer(answer.id);
  } else if (answer) {
    if (JSON.stringify(answer.value) === JSON.stringify(value)) await repo.removeAnswer(answer.id);
    else await repo.updateAnswerValue(answer.id, value);
  } else {
    await addNew(value);
  }
  await reload();
}

function answerTap(unit, value) {
  if (C.view === 'edit-daily') {
    // Once-a-day: edit the day's latest answer, or add it if missing
    return applyAnswer(unit, value, C.answers, (v) => repo.recordDailyAnswer(unit, v, C.day));
  }
  return applyAnswer(unit, value, cardAnswers(), (v) => repo.recordAnswerInEntry(C.editEntryId, unit, v));
}

async function applyTime() {
  const d = parseDayKey(C.picker.day);
  d.setHours(C.picker.hour, C.picker.minute, 0, 0);
  if (C.timeFor === 'entry') {
    // Move only this card's repeatable answers; once-a-day answers stay put
    const ids = cardRepeatableAnswers().map((a) => a.id);
    const entry = await repo.moveAnswersToNewEntry(ids, d);
    C.day = entry.day;
    C.month = entry.day.slice(0, 7);
    C.editEntryId = entry.id;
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
        C.month = dayKey(new Date(y, m - 1 + (action === 'month-next' ? 1 : -1), 1)).slice(0, 7);
      });
    case 'pick-day': return run(() => goToDay(day));
    case 'day-prev': return run(() => goToDay(addDays(C.day, -1)));
    case 'day-next': return run(() => goToDay(addDays(C.day, 1)));
    case 'toggle-card':
      return run(() => { C.expanded.has(entry) ? C.expanded.delete(entry) : C.expanded.add(entry); });
    case 'edit-entry': return run(() => openCardEditor(entry));
    case 'edit-daily': return run(openDailyEditor);
    case 'answer-again': return run(() => startAnswering('again'));
    case 'answer-missing':
      return run(() => (isRepeatable(getUnit(key)) ? startAnswering('due') : openDailyEditor()));
    case 'answer': return run(() => answerTap(getUnit(key), decodeValue(el.dataset.value)));
    case 'multi-done': return run(() => {});
    case 'toggle-hours':
      return run(() => { C.expandedHours.has(key) ? C.expandedHours.delete(key) : C.expandedHours.add(key); });
    case 'edit-time': return run(() => openTimePicker('entry'));
    case 'edit-delete': return run(() => { C.view = 'delete'; });
    case 'confirm-delete':
      return run(async () => { await repo.removeAnswers(cardRepeatableAnswers().map((a) => a.id)); C.view = 'day'; await reload(); });
    case 'cancel-delete': return run(() => { C.view = 'edit'; });
    case 'edit-done': return run(() => { C.view = 'day'; });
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
    // notes
    case 'edit-note': return run(() => { C.noteId = el.dataset.note; C.noteConfirm = false; C.view = 'note'; });
    case 'play-note': return run(() => togglePlay(el.dataset.audio, () => run(() => {})));
    case 'note-done':
      return run(async () => {
        await autosave.flush();
        stopPlaying();
        const n = await repo.getNote(C.noteId);
        if (n && !n.deleted && !n.text.trim() && !n.audio_id) await repo.deleteNote(n.id); // empty note
        C.view = 'day';
        await reload();
      });
    case 'note-delete': return run(async () => { await autosave.flush(); stopPlaying(); C.noteConfirm = true; });
    case 'note-delete-cancel': return run(() => { C.noteConfirm = false; });
    case 'note-delete-confirm': return run(async () => { await repo.deleteNote(C.noteId); C.view = 'day'; await reload(); });
    default:
  }
}

function onChange(e) {
  if (e.target.dataset.action === 'tp-date' && e.target.value) run(() => { C.picker.day = e.target.value; });
}

// Note text is saved shortly after typing stops ({ id, text })
const autosave = makeAutosave(({ id, text }) => repo.updateNoteText(id, text));

function onInput(e) {
  if (!e.target.matches('[data-note-text]') || !C.noteId) return;
  const n = currentNote();
  if (n) n.text = e.target.value;
  autosave.queue({ id: C.noteId, text: e.target.value });
}

/** Called by app.js when another tab is opened */
export function leave() {
  stopPlaying();
  autosave.flush();
}

const currentNote = () => C.notes.find((n) => n.id === C.noteId);

// ---------- drawing -------------------------------------------------------

function draw() {
  if (!root || !root.querySelector(':scope > .calendar-screen')) return; // user switched tab
  const error = C.error ? `<div class="error-box">Could not save: ${esc(C.error)}
    <button type="button" class="link-btn small" data-action="dismiss-error">OK</button></div>` : '';
  const views = { edit: drawCardEditor, 'edit-daily': drawDailyEditor, time: drawTime, delete: drawDelete, note: drawNote };
  const body = (views[C.view] || drawDay)();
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
    const has = C.daysWithEntries.has(key);
    const cls = [key === C.day && 'selected', key === today && 'today', has && 'has-entries'].filter(Boolean).join(' ');
    cells.push(`<button type="button" class="cal-cell ${cls}" data-action="pick-day" data-day="${key}"
      aria-label="${esc(shortDate(key))}${has ? ', has answers' : ''}">${d}</button>`);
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
  return `
    <header class="screen-header"><h1>Calendar</h1></header>
    ${drawMonth()}
    <div class="day-nav">
      <button type="button" class="btn icon-btn" data-action="day-prev" aria-label="Previous day">‹</button>
      <div class="day-nav-title"><strong>${esc(dayHeading(C.day, today))}</strong>
        <span class="sub">${esc(shortDate(C.day))}</span></div>
      <button type="button" class="btn icon-btn" data-action="day-next" aria-label="Next day">›</button>
    </div>
    ${renderDay({
      tile: dailyTile(C.answers),
      cards: throughTheDay(C.entries, C.answers, C.notes),
      missing: notCaptured(C.answers),
    }, C.expanded, (C.notes.find((n) => isPlaying(n.audio_id)) || {}).audio_id || null)}`;
}

function drawNote() {
  const n = currentNote();
  if (!n) { C.view = 'day'; return drawDay(); }
  return renderNoteEditor(n, {
    playing: isPlaying(n.audio_id), confirmDelete: C.noteConfirm,
    title: n.audio_id || n.audio_deleted ? 'Voice note' : 'Note',
  });
}

/** One question in an editor (with follow-ups), values from `scope` answers */
function editorQuestion(unit, scope) {
  const value = stateOf(unit, scope).answer?.value;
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
        value: stateOf(f, scope).answer?.value,
        expanded: C.expandedHours.has(f.key),
        followUp: true, showSkip: false, multiDone: true,
      });
    }
  }
  return html;
}

/** Questions list with the traits heading inserted where the group starts */
function editorList(units, scope) {
  let html = '', lastGroup = null;
  for (const u of units) {
    if (u.groupPrompt && u.groupPrompt !== lastGroup) html += `<p class="group-prompt">${esc(u.groupPrompt)}</p>`;
    lastGroup = u.groupPrompt || null;
    html += editorQuestion(u, scope);
  }
  return html;
}

function drawDailyEditor() {
  const { main, skipped } = C.editList;
  return `
    <header class="screen-header">
      <div><h1>Edit daily answers</h1><span class="sub">${esc(shortDate(C.day))}</span></div>
      <button type="button" class="link-btn" data-action="edit-done">Done</button>
    </header>
    <p class="hint">Once-a-day questions. Tap to change; tap a selected answer to remove it.</p>
    ${editorList(main, C.answers)}
    ${skipped.length ? `<h2 class="section-title">Skipped — answer now</h2>${editorList(skipped, C.answers)}` : ''}
    <div class="actions"><button type="button" class="btn primary" data-action="edit-done">Done</button></div>`;
}

function drawCardEditor() {
  const entry = cardEntry();
  if (!entry) { C.view = 'day'; return drawDay(); }
  const { answeredHere, others, skipped } = C.editList;
  const scope = cardAnswers();
  return `
    <header class="screen-header">
      <div><h1>Edit answers</h1>
        <span class="sub">${esc(shortDate(entry.day))} · ${esc(entry.time.slice(11, 16))}</span></div>
      <button type="button" class="link-btn" data-action="edit-done">Done</button>
    </header>
    <p class="hint">Tap to change; tap a selected answer to remove it.</p>
    <div class="actions row">
      <button type="button" class="btn" data-action="edit-time">Change time</button>
      <button type="button" class="btn danger" data-action="edit-delete">Delete</button>
    </div>
    ${editorList(answeredHere, scope)}
    ${others.length ? `<h2 class="section-title">Not answered at this time</h2>${editorList(others, scope)}` : ''}
    ${skipped.length ? `<h2 class="section-title">Skipped today — answer now</h2>${editorList(skipped, scope)}` : ''}
    <div class="actions"><button type="button" class="btn primary" data-action="edit-done">Done</button></div>`;
}

function drawTime() {
  const title = C.timeFor === 'entry' ? 'Change time' : 'When were these answers?';
  return `
    <header class="screen-header"><h1>${title}</h1></header>
    ${renderTimePicker(C.picker, dayKey(now()))}`;
}

function drawDelete() {
  const n = cardRepeatableAnswers().length;
  return `
    <header class="screen-header"><h1>Delete these answers?</h1></header>
    <p>This removes the ${n} answer${n === 1 ? '' : 's'} recorded at ${esc(cardEntry()?.time.slice(11, 16) || '')}.
      Daily answers are not affected.</p>
    <div class="actions">
      <button type="button" class="btn danger" data-action="confirm-delete">Delete</button>
      <button type="button" class="btn" data-action="cancel-delete">Cancel</button>
    </div>`;
}
