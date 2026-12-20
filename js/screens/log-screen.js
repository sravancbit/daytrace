/* =========================================================================
   log-screen.js — the Log screen (the app's home screen).

   Views:
     round  questions, up to 4 per screen; auto-advances when a screen is
            fully answered or skipped. ‹ Back / Next › at the bottom.
     done   "All done for now" + Daily tile, cards, Answer again / Answer skipped
     all    every question on one pane, to review or correct answers
     time   change the check-in's date/time (back/future-dating)
     voice  recording a voice note (🎤 in the top bar; Stop / Type instead)
     note   the note just made (or one tapped under "All done"): text
            auto-saves; ▶ Play; Delete; Done returns to where you were

   Which questions to ask, and in what order, is decided in
   js/logic/questions.js. Saving is done by js/storage/repository.js.
   This file only connects the two to the screen.
   ========================================================================= */

import * as repo from '../storage/repository.js';
import { now, dayKey, parseDayKey, formatClock, dayHeading, shortDate, hourLabel } from '../logic/time.js';
import {
  topLevelUnits, getUnit, followUpsOf, stateOf, buildQueue, paginate, daySummary, eveningStartHour,
} from '../logic/questions.js';
import { renderQuestion, decodeValue, esc } from '../ui/question-view.js';
import { renderTimePicker } from '../ui/time-picker.js';
import { renderDay } from '../ui/timeline-view.js';
import { dailyTile, throughTheDay } from '../logic/day-view.js';
import { navigate, takeIntent } from '../navigation.js';
import { startRecording, canRecord } from '../speech/voice-recorder.js';
import { renderRecording, renderNoteEditor, makeAutosave, clockSecs } from '../ui/note-view.js';
import { togglePlay, stopPlaying, isPlaying } from '../ui/audio-player.js';
import { APP_CONFIG } from '../config/app-config.js';
import { failingTooLong } from '../backup/backup.js';

// The 5 repeatable questions "Answer again" asks (shown so it's clear)
const AGAIN_SUMMARY = 'tasks, focus, mood, physical, appetite';

const ADVANCE_DELAY_MS = 350; // short pause so you see your tap before the next screen

let root = null; // the <main> element
let S = null;    // screen state (reset each time the Log tab opens)

function newRound() {
  return {
    answered: {},          // question key → answer id saved in this round
    skipped: new Map(),    // question key → 'skipped' | 'skipped_day'
    multiDone: new Set(),  // multi-select questions confirmed with Done
  };
}

export function render(container) {
  root = container;
  // Another screen (Calendar) may send us here with instructions:
  // { mode: 'again' | 'due', day, time } e.g. a back-dated "Answer again"
  const intent = takeIntent() || {};
  S = {
    day: intent.day || dayKey(now()),
    view: 'round', prevView: 'round', mode: 'due',
    pages: [], pageIndex: 0, round: newRound(),
    expanded: new Set(),   // hour questions showing "other hours"
    expandedCards: new Set(), // timeline cards opened under "All done"
    pendingTime: intent.time || null, // time chosen for the next check-in (Date)
    picker: null,          // time picker selection
    answers: [], entries: [], notes: [], activeEntry: null, error: null,
    backupFailingSince: null, // set when Google Drive backup has failed for over a day
    // voice notes
    rec: null, recText: '', recSecs: 0, // the recording in progress
    noteId: null, note: null, noteConfirm: false, noteMessage: '', noteReturn: 'round',
    focusNote: false, // put the cursor in the text box after drawing (typed note)
  };
  root.onclick = onClick;
  root.onchange = onChange;
  root.oninput = onInput;
  root.innerHTML = '<div class="log-screen"><p class="placeholder">Loading…</p></div>';
  run(async () => {
    await reload();
    if (intent.mode === 'again') await startAgain();
    else startRound(intent.mode || 'due');
  });
}

/** "Answer again" always starts a separate check-in (a new timeline point) */
async function startAgain() {
  await repo.endActiveEntry();
  S.activeEntry = null;
  startRound('again');
}

// ---------- running actions one at a time ---------------------------------

// Taps can arrive faster than saving finishes; this runs them in order.
let chain = Promise.resolve();
function run(action) {
  chain = chain
    .then(action)
    .catch((err) => { console.error(err); S.error = String(err && err.message || err); })
    .then(draw);
}

async function reload() {
  const { answers, entries, notes } = await repo.getDay(S.day);
  S.answers = answers;
  S.entries = entries;
  S.notes = notes;
  S.activeEntry = await repo.getActiveEntry();
  if (S.noteId) S.note = await repo.getNote(S.noteId);
  S.backupFailingSince = await failingTooLong();
}

/** Called by app.js when another tab is opened: finish what is in progress */
export function leave() {
  if (!S) return;
  stopPlaying();
  autosave.flush();
  if (S.rec) {
    const rec = S.rec;
    const time = S.pendingTime;
    S.rec = null;
    // Keep what was said: save it as a note
    chain = chain.then(async () => {
      const r = await rec.stop();
      if (r && (r.text || r.audio)) await repo.saveNote({ text: r.text, source: 'dictation', audio: r.audio, time });
    }).catch((err) => console.error(err));
  }
}

function startRound(mode) {
  S.mode = mode;
  const queue = buildQueue(S.day, S.answers, now(), mode);
  S.pages = paginate(queue);
  S.pageIndex = 0;
  S.round = newRound();
  S.view = queue.length ? 'round' : 'done';
}

// ---------- helpers -------------------------------------------------------

const answerById = (id) => S.answers.find((a) => a.id === id);
const currentPage = () => S.pages[S.pageIndex] || [];
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Value shown as selected for a question, in the current view */
function shownValue(unit) {
  if (S.view === 'all') return stateOf(unit, S.answers).answer?.value;
  const id = S.round.answered[unit.key];
  return id ? answerById(id)?.value : undefined;
}

/** Follow-ups to show under a question (only when its answer calls for them) */
function visibleFollowUps(unit) {
  const v = shownValue(unit);
  if (v === undefined) return [];
  return followUpsOf(unit.key).filter((f) => f.showIf(v));
}

function isResolved(unit) {
  if (S.round.skipped.has(unit.key)) return true;
  if (unit.type === 'multi') return S.round.multiDone.has(unit.key);
  return !!S.round.answered[unit.key];
}

function pageResolved() {
  return currentPage().every((u) => isResolved(u) && visibleFollowUps(u).every(isResolved));
}

function maybeAdvance() {
  if (S.view !== 'round' || !pageResolved()) return;
  const page = S.pageIndex;
  setTimeout(() => run(() => {
    if (S.view === 'round' && S.pageIndex === page && pageResolved()) advance();
  }), ADVANCE_DELAY_MS);
}

function advance() {
  // Recalculate the remaining questions from the latest answers, so e.g.
  // "Not taken today" removes wear-off, and newly-due questions are added.
  // Questions already shown in this round are not repeated.
  if (S.mode === 'due') {
    const done = S.pages.slice(0, S.pageIndex + 1);
    const shown = new Set(done.flat().map((u) => u.key));
    const rest = buildQueue(S.day, S.answers, now(), 'due').filter((u) => !shown.has(u.key));
    S.pages = [...done, ...paginate(rest)];
  }
  if (S.pageIndex < S.pages.length - 1) S.pageIndex++;
  else S.view = 'done';
  window.scrollTo(0, 0);
}

/** Make sure new answers go to an entry on the day being shown */
async function ensureEntryDay() {
  // A chosen time (back/future-dating) always starts its own check-in
  if (S.activeEntry && (S.activeEntry.day !== S.day || S.pendingTime)) {
    await repo.endActiveEntry();
    S.activeEntry = null;
  }
}

async function saveNew(unit, value) {
  await ensureEntryDay();
  const a = await repo.recordAnswer(unit, value, { time: S.pendingTime });
  S.pendingTime = null;
  return a;
}

// ---------- actions -------------------------------------------------------

/** Tap on an answer during a round */
async function answerInRound(unit, value) {
  const id = S.round.answered[unit.key];
  if (unit.type === 'multi') {
    const cur = id ? [...(answerById(id)?.value || [])] : [];
    const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
    if (!id) S.round.answered[unit.key] = (await saveNew(unit, next)).id;
    else if (next.length) await repo.updateAnswerValue(id, next);
    else { await repo.removeAnswer(id); delete S.round.answered[unit.key]; }
  } else if (id) {
    // Same value again = remove it; different value = correct it
    if (sameValue(answerById(id)?.value, value)) { await repo.removeAnswer(id); delete S.round.answered[unit.key]; }
    else await repo.updateAnswerValue(id, value);
  } else {
    S.round.answered[unit.key] = (await saveNew(unit, value)).id;
  }
  S.round.skipped.delete(unit.key);
  await reload();
  maybeAdvance();
}

/** Tap on an answer in the All view: corrects the latest answer */
async function answerInAll(unit, value) {
  const { answer } = stateOf(unit, S.answers);
  if (unit.type === 'multi') {
    const cur = answer ? [...answer.value] : [];
    const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
    if (!answer) await saveNew(unit, next);
    else if (next.length) await repo.updateAnswerValue(answer.id, next);
    else await repo.removeAnswer(answer.id);
  } else if (answer) {
    if (sameValue(answer.value, value)) await repo.removeAnswer(answer.id);
    else await repo.updateAnswerValue(answer.id, value);
  } else {
    await saveNew(unit, value);
  }
  await reload();
}

async function skip(unit, status) {
  const id = S.round.answered[unit.key];
  if (id) { await repo.removeAnswer(id); delete S.round.answered[unit.key]; }
  await repo.recordSkip(unit, S.day, status);
  S.round.skipped.set(unit.key, status);
  await reload();
  maybeAdvance();
}

/** Next ›: anything unanswered on this screen counts as skipped */
async function next() {
  for (const u of currentPage()) {
    for (const x of [u, ...visibleFollowUps(u)]) {
      if (isResolved(x)) continue;
      if (x.type === 'multi' && S.round.answered[x.key]) S.round.multiDone.add(x.key);
      else { await repo.recordSkip(x, S.day, 'skipped'); S.round.skipped.set(x.key, 'skipped'); }
    }
  }
  await reload();
  advance();
}

function openTimePicker() {
  const base = S.activeEntry ? new Date(S.activeEntry.time) : (S.pendingTime || now());
  S.picker = { day: S.activeEntry ? S.activeEntry.day : dayKey(base), hour: base.getHours(), minute: Math.floor(base.getMinutes() / 15) * 15 };
  if (S.view !== 'time') S.prevView = S.view;
  S.view = 'time';
}

async function applyTime() {
  const d = parseDayKey(S.picker.day);
  d.setHours(S.picker.hour, S.picker.minute, 0, 0);
  if (S.activeEntry) await repo.setEntryTime(S.activeEntry.id, d);
  else S.pendingTime = d;
  S.day = S.picker.day;
  await reload();
  startRound('due');
}

async function useCurrentTime() {
  S.pendingTime = null;
  if (S.activeEntry && S.activeEntry.time_overridden) await repo.endActiveEntry();
  S.day = dayKey(now());
  await reload();
  startRound('due');
}

// ---------- voice notes ---------------------------------------------------

// Saves the note text shortly after typing stops ({ id, text })
const autosave = makeAutosave(({ id, text }) => repo.updateNoteText(id, text));

/** 🎤: start recording (the microphone stays open afterwards; see voice-recorder.js) */
async function voiceStart() {
  if (S.view !== 'voice' && S.view !== 'note') S.noteReturn = S.view;
  if (!canRecord()) return openNewTypedNote('Recording is not available in this browser. You can type the note.');
  S.view = 'voice';
  S.recText = '';
  S.recSecs = 0;
  draw();
  try {
    S.rec = await startRecording({
      onText: (text) => { S.recText = text; updateRecordingView(); },
      onTick: (secs) => { S.recSecs = secs; updateRecordingView(); },
      onLimit: () => run(voiceStop),
    });
  } catch (err) {
    const why = err && err.name === 'NotAllowedError' ? 'Microphone permission was not given.' : `Microphone not available (${err.message || err}).`;
    await openNewTypedNote(`${why} You can type the note instead.`);
  }
}

/** Update only the live text and timer while recording (no full redraw) */
function updateRecordingView() {
  const live = root && root.querySelector('.voice-live');
  if (live) live.textContent = S.recText || 'Speak now… your words appear here.';
  const timer = root && root.querySelector('.voice-timer');
  if (timer) timer.textContent = `${clockSecs(S.recSecs)} / ${clockSecs(APP_CONFIG.voiceNoteMaxSeconds)}`;
}

/** ■ Stop: save the note straight away, then show it for editing */
async function voiceStop() {
  if (!S.rec) return;
  const rec = S.rec;
  S.rec = null;
  const r = await rec.stop();
  if (!r) return;
  await ensureEntryDay();
  const note = await repo.saveNote({ text: r.text, source: 'dictation', audio: r.audio, time: S.pendingTime });
  S.pendingTime = null;
  let message = '';
  if (!r.text && !r.audio) message = 'Nothing was recorded. You can type the note.';
  else if (!r.text) message = 'No words were recognised. The recording is saved; you can type the text.';
  await openNote(note.id, message);
}

/** "Type instead": drop the recording in progress and start a typed note */
async function voiceType() {
  if (S.rec) { const rec = S.rec; S.rec = null; await rec.stop(); }
  await openNewTypedNote('');
}

async function openNewTypedNote(message) {
  await ensureEntryDay();
  const note = await repo.saveNote({ text: '', source: 'typed', time: S.pendingTime });
  S.pendingTime = null;
  await openNote(note.id, message);
  S.focusNote = true;
}

async function openNote(noteId, message = '') {
  S.noteId = noteId;
  S.noteConfirm = false;
  S.noteMessage = message;
  S.view = 'note';
  await reload();
}

/** Done: save, drop an empty note (no text, no recording), go back */
async function noteDone() {
  await autosave.flush();
  stopPlaying();
  const note = await repo.getNote(S.noteId);
  if (note && !note.deleted && !note.text.trim() && !note.audio_id) await repo.deleteNote(note.id);
  closeNote();
  await reload();
}

function closeNote() {
  S.noteId = null;
  S.note = null;
  S.view = S.noteReturn === 'round' && !S.pages.length ? 'done' : S.noteReturn;
}

async function play(audioId) {
  await togglePlay(audioId, () => run(() => {}));
}

// ---------- tap handling --------------------------------------------------

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el || !root.contains(el)) return;
  const { action, key } = el.dataset;
  const unit = key ? getUnit(key) : null;

  switch (action) {
    case 'answer':
      return run(() => (S.view === 'all' ? answerInAll(unit, decodeValue(el.dataset.value)) : answerInRound(unit, decodeValue(el.dataset.value))));
    case 'multi-done':
      return run(() => { S.round.multiDone.add(key); maybeAdvance(); });
    case 'skip': return run(() => skip(unit, 'skipped'));
    case 'skip-day': return run(() => skip(unit, 'skipped_day'));
    case 'toggle-hours':
      return run(() => { S.expanded.has(key) ? S.expanded.delete(key) : S.expanded.add(key); });
    case 'back':
      return run(() => {
        // From "All done", Back returns to the last question screen
        if (S.view === 'done') { if (S.pages.length) { S.view = 'round'; S.pageIndex = S.pages.length - 1; } }
        else if (S.pageIndex > 0) S.pageIndex--;
      });
    case 'next': return run(next);
    case 'again': return run(startAgain);
    case 'continue': return run(async () => { await reload(); startRound('due'); });
    case 'toggle-all':
      return run(async () => {
        await reload();
        if (S.view === 'all') startRound('due');
        else S.view = 'all';
      });
    case 'open-time': return run(openTimePicker);
    case 'tp-day': return run(() => { S.picker.day = el.dataset.value; });
    case 'tp-hour': return run(() => { S.picker.hour = Number(el.dataset.value); });
    case 'tp-min': return run(() => { S.picker.minute = Number(el.dataset.value); });
    case 'tp-apply': return run(applyTime);
    case 'tp-now': return run(useCurrentTime);
    case 'tp-cancel': return run(() => { S.view = S.prevView; });
    case 'dismiss-error': return run(() => { S.error = null; });
    case 'toggle-card':
      return run(() => { const id = el.dataset.entry; S.expandedCards.has(id) ? S.expandedCards.delete(id) : S.expandedCards.add(id); });
    case 'edit-entry': return navigate('calendar', { editEntry: el.dataset.entry });
    case 'edit-daily': return navigate('calendar', { editDaily: true, day: S.day });
    case 'answer-again': return run(startAgain);
    // voice notes
    case 'voice-start': return run(voiceStart);
    case 'voice-stop': return run(voiceStop);
    case 'voice-type': return run(voiceType);
    case 'edit-note':
      return run(async () => { await autosave.flush(); S.noteReturn = S.view; await openNote(el.dataset.note); });
    case 'note-done': return run(noteDone);
    case 'note-delete': return run(async () => { await autosave.flush(); stopPlaying(); S.noteConfirm = true; });
    case 'note-delete-cancel': return run(() => { S.noteConfirm = false; });
    case 'note-delete-confirm':
      return run(async () => { await repo.deleteNote(S.noteId); closeNote(); await reload(); });
    case 'play-note': return run(() => play(el.dataset.audio));
    default:
  }
}

function onChange(e) {
  if (e.target.dataset.action === 'tp-date' && e.target.value) {
    run(() => { S.picker.day = e.target.value; });
  }
}

/** Typing in a note: keep the text and auto-save it (no redraw while typing) */
function onInput(e) {
  if (!e.target.matches('[data-note-text]') || !S.noteId) return;
  if (S.note) S.note.text = e.target.value;
  autosave.queue({ id: S.noteId, text: e.target.value });
}

// ---------- drawing -------------------------------------------------------

function draw() {
  // Don't draw if the user has moved to another tab meanwhile
  if (!root || !root.querySelector(':scope > .log-screen')) return;

  const today = dayKey(now());
  const error = S.error ? `<div class="error-box">Could not save: ${esc(S.error)}
    <button type="button" class="link-btn small" data-action="dismiss-error">OK</button></div>` : '';

  // The note editor has its own header
  if (S.view === 'note' && S.note && !S.note.deleted) {
    root.innerHTML = `<div class="log-screen" data-view="note">${error}${renderNoteEditor(S.note, {
      playing: isPlaying(S.note.audio_id), confirmDelete: S.noteConfirm, message: S.noteMessage,
      title: S.note.audio_id || S.note.audio_deleted ? 'Voice note' : 'Note',
    })}</div>`;
    if (S.focusNote) { S.focusNote = false; root.querySelector('[data-note-text]')?.focus(); }
    return;
  }
  if (S.view === 'note') closeNote(); // the note was removed meanwhile

  const shownTime = S.activeEntry ? S.activeEntry.time.slice(11, 16) : formatClock(S.pendingTime || now());
  const tools = S.view === 'time' || S.view === 'voice' ? '' : `
      <div class="header-tools">
        <button type="button" class="btn mic-btn" data-action="voice-start" aria-label="Record a voice note">🎤</button>
        <button type="button" class="link-btn" data-action="toggle-all">${S.view === 'all' ? 'Close' : 'All'}</button>
      </div>`;
  const header = `
    <header class="screen-header">
      <div>
        <h1>${esc(dayHeading(S.day, today))}</h1>
        <button type="button" class="sub time-btn" data-action="open-time" aria-label="Change date and time">
          ${esc(shortDate(S.day))} · ${esc(shownTime)} <span aria-hidden="true">✎</span></button>
      </div>
      ${tools}
    </header>`;

  let body = '';
  if (S.view === 'voice') body = renderRecording({ text: S.recText, secs: S.recSecs, maxSeconds: APP_CONFIG.voiceNoteMaxSeconds });
  else if (S.view === 'round') body = drawRound();
  else if (S.view === 'done') body = drawDone();
  else if (S.view === 'all') body = drawAll();
  else if (S.view === 'time') body = renderTimePicker(S.picker, today);

  const backupWarn = S.backupFailingSince && S.view !== 'voice' ? `<div class="backup-warn">Backup to Google Drive hasn't worked since ${esc(shortDate(dayKey(new Date(S.backupFailingSince))))}.
    <a href="#settings">Check Settings</a></div>` : '';
  root.innerHTML = `<div class="log-screen" data-view="${S.view}">${header}${backupWarn}${error}${body}</div>`;
}

/** One question plus its visible follow-ups */
function drawQuestion(unit, showSkip) {
  const inRound = S.view === 'round';
  const status = inRound ? S.round.skipped.get(unit.key) : stateOf(unit, S.answers).status;
  let html = renderQuestion(unit, {
    value: shownValue(unit),
    status: status === 'skipped' || status === 'skipped_day' ? status : undefined,
    expanded: S.expanded.has(unit.key),
    showSkip,
    multiDone: S.round.multiDone.has(unit.key),
  });
  for (const f of visibleFollowUps(unit)) {
    html += renderQuestion(f, {
      value: shownValue(f),
      status: inRound ? S.round.skipped.get(f.key) : undefined,
      expanded: S.expanded.has(f.key),
      followUp: true,
      showSkip: showSkip && f.type !== 'multi',
      multiDone: S.round.multiDone.has(f.key),
    });
  }
  return html;
}

/** Questions list with the autistic-traits heading inserted where the group starts */
function drawList(units, showSkip) {
  let html = '';
  let lastGroup = null;
  for (const u of units) {
    if (u.groupPrompt && u.groupPrompt !== lastGroup) html += `<p class="group-prompt">${esc(u.groupPrompt)}</p>`;
    lastGroup = u.groupPrompt || null;
    html += drawQuestion(u, showSkip);
  }
  return html;
}

function drawRound() {
  const total = S.pages.length;
  return `
    ${S.mode === 'again' ? '<p class="mode-note">Answering again</p>' : ''}
    ${drawList(currentPage(), true)}
    <nav class="pager" aria-label="Question screens">
      <button type="button" class="btn" data-action="back" ${S.pageIndex === 0 ? 'disabled' : ''}>‹ Back</button>
      <span class="pager-count">${S.pageIndex + 1} of ${total}</span>
      <button type="button" class="btn" data-action="next">Next ›</button>
    </nav>`;
}

function drawDone() {
  const sum = daySummary(S.day, S.answers, now());
  const waiting = sum.pendingDue + sum.skipped;
  // Continue (unanswered questions) is the main action if there are any.
  // "Answer again" sits with the day's answers below. Skipped = small link.
  const continueBtn = sum.pendingDue
    ? `<button type="button" class="btn primary" data-action="continue">Continue (${waiting})</button>` : '';
  const skippedLink = !sum.pendingDue && sum.skipped
    ? `<button type="button" class="link-btn" data-action="continue">Answer skipped (${sum.skipped})</button>` : '';
  const later = sum.laterToday
    ? `<p class="hint">Evening questions appear from ${esc(hourLabel(Math.ceil(eveningStartHour(S.answers))))}.</p>` : '';
  // Back is only possible if questions were shown in this visit
  const back = S.pages.length
    ? `<nav class="pager"><button type="button" class="btn" data-action="back">‹ Back</button></nav>` : '';
  return `
    <div class="done">
      <p class="done-title">All done for now ✓</p>
      ${later}
      <div class="actions">
        ${continueBtn}
        ${skippedLink}
      </div>
    </div>
    ${back}
    <h2 class="section-title">${esc(dayHeading(S.day, dayKey(now())))}</h2>
    ${renderDay({
      tile: dailyTile(S.answers),
      cards: throughTheDay(S.entries, S.answers, S.notes),
      missing: null, // the questions above already cover what's missing
    }, S.expandedCards, playingAudioId())}
    <p class="hint again-hint">Answer again asks: ${AGAIN_SUMMARY}.</p>`;
}

/** The audio id of the note now playing, if it is one of this day's notes */
function playingAudioId() {
  const n = S.notes.find((x) => isPlaying(x.audio_id));
  return n ? n.audio_id : null;
}

function drawAll() {
  return `<p class="hint">Your latest answers today. Tap to change; tap a selected answer to remove it.</p>
    ${drawList(topLevelUnits(), false)}`;
}
