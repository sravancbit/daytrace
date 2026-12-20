/* =========================================================================
   repository.js — saving and reading DayTrace data.

   Record types (see PROJECT_SPEC.md "Data model"):
     Entry  — one check-in moment. Taps within APP_CONFIG.entryGroupingMinutes
              of each other belong to the same entry.
     Answer — one answered or skipped question. Fields:
              category  e.g. "focus", "sleep_hours", "autistic_traits"
              item      sub-question id (autistic traits only), else null
              value     option id, array of ids (multi), or hour number
              status    "answered" | "skipped" | "skipped_day"
     Note   — a voice or typed note (Step 3b). Joins the check-in it was
              made in (same 5-minute rule) but is shown as its own card.
              text                 editable text
              transcript_original  dictated text exactly as recognised
              text_source          "dictation" | "dictation_edited" | "typed" | "none"
              audio_id             its recording in the audio store, or null
     Audio  — the raw recording (Blob) of a note. Raw recordings can be
              removed for good (Settings → delete old recordings);
              the note's text is kept.

   Every record carries user_id (multi-user ready), ISO time with timezone,
   day, created_at, updated_at and deleted (records are never hard-deleted,
   so a future cloud sync can see removals).
   ========================================================================= */

import * as db from './db.js';
import { now, dayKey, toLocalISO } from '../logic/time.js';
import { APP_CONFIG } from '../config/app-config.js';

const SCHEMA_VERSION = 1;

// ---------- ids and user ---------------------------------------------------

function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  // Fallback for older browsers
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (crypto.getRandomValues(new Uint8Array(1))[0] & 15);
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}

/** This device's user id, created on first use. Real login comes in a later MVP. */
export async function getUserId() {
  const row = await db.get('meta', 'user_id');
  if (row) return row.value;
  const id = 'local-' + uuid();
  await db.put('meta', { key: 'user_id', value: id });
  return id;
}

function stamp() {
  return toLocalISO(now());
}

// ---------- reading --------------------------------------------------------

/** Everything saved for one day (deleted records left out). */
export async function getDay(day) {
  const [entries, answers, notes] = await Promise.all([
    db.getByDay('entries', day), db.getByDay('answers', day), db.getByDay('notes', day)]);
  return {
    entries: entries.filter((e) => !e.deleted),
    answers: answers.filter((a) => !a.deleted),
    notes: notes.filter((n) => !n.deleted),
  };
}

// ---------- entries --------------------------------------------------------

/**
 * The check-in currently being filled in: the last entry, if something was
 * saved to it within the grouping window. Otherwise null.
 */
export async function getActiveEntry() {
  const row = await db.get('meta', 'active_entry');
  if (!row) return null;
  const ageMin = (now().getTime() - row.lastActivity) / 60000;
  if (ageMin > APP_CONFIG.entryGroupingMinutes) return null;
  const entry = await db.get('entries', row.entryId);
  return entry && !entry.deleted ? entry : null;
}

/** Close the current check-in, so the next answer starts a new entry. */
export async function endActiveEntry() {
  await db.put('meta', { key: 'active_entry', entryId: null, lastActivity: 0 });
}

async function touchActiveEntry(entryId) {
  await db.put('meta', { key: 'active_entry', entryId, lastActivity: now().getTime() });
}

/** Create a new entry. time = Date the user chose, or now. */
export async function createEntry(time = null) {
  const when = time || now();
  const entry = {
    id: 'e-' + uuid(),
    user_id: await getUserId(),
    day: dayKey(when),
    time: toLocalISO(when),
    time_overridden: !!time,
    created_at: stamp(),
    updated_at: stamp(),
    deleted: false,
    schema_version: SCHEMA_VERSION,
  };
  await db.put('entries', entry);
  await touchActiveEntry(entry.id);
  return entry;
}

/** Change an entry's time (back/future-dating). Its answers move with it. */
export async function setEntryTime(entryId, date) {
  const entry = await db.get('entries', entryId);
  const oldDay = entry.day;
  Object.assign(entry, { day: dayKey(date), time: toLocalISO(date), time_overridden: true, updated_at: stamp() });
  await db.put('entries', entry);
  const answers = (await db.getByDay('answers', oldDay)).filter((a) => a.entry_id === entryId);
  for (const a of answers) {
    Object.assign(a, { day: entry.day, time: entry.time, updated_at: stamp() });
    await db.put('answers', a);
  }
  const notes = (await db.getByDay('notes', oldDay)).filter((n) => n.entry_id === entryId);
  for (const n of notes) {
    Object.assign(n, { day: entry.day, time: entry.time, updated_at: stamp() });
    await db.put('notes', n);
  }
  return entry;
}

// ---------- answers --------------------------------------------------------

/**
 * Save an answer. Joins the active check-in, or starts a new one
 * (at `time` if the user changed the time, else now).
 */
export async function recordAnswer(unit, value, { time = null } = {}) {
  const entry = (await getActiveEntry()) || (await createEntry(time));
  const answer = await saveAnswerTo(entry, unit, value);
  await touchActiveEntry(entry.id);
  return answer;
}

/** Save an answer into a specific (earlier) check-in — used when updating it. */
export async function recordAnswerInEntry(entryId, unit, value) {
  const entry = await db.get('entries', entryId);
  return saveAnswerTo(entry, unit, value);
}

async function saveAnswerTo(entry, unit, value) {
  const answer = {
    id: 'a-' + uuid(),
    user_id: entry.user_id,
    entry_id: entry.id,
    day: entry.day,
    time: entry.time,
    category: unit.category,
    item: unit.item,
    value,
    status: 'answered',
    created_ms: now().getTime(), // exact order when two answers share a second
    created_at: stamp(),
    updated_at: stamp(),
    deleted: false,
    schema_version: SCHEMA_VERSION,
  };
  await db.put('answers', answer);
  return answer;
}

/**
 * Save a once-a-day answer from the Daily tile. It joins the active
 * check-in if that is on the same day, else gets its own record time
 * (stored, not shown): now for today, or that day at the current clock time.
 */
export async function recordDailyAnswer(unit, value, day) {
  const active = await getActiveEntry();
  if (active && active.day === day) return recordAnswer(unit, value);
  const t = now();
  const when = new Date(`${day}T00:00`);
  when.setHours(t.getHours(), t.getMinutes(), t.getSeconds(), 0);
  const entry = await createEntry(day === dayKey(t) ? null : when);
  return saveAnswerTo(entry, unit, value);
}

/**
 * Move some answers of a check-in to a NEW check-in at `date`
 * (used to re-time a repeatable card without moving the once-a-day
 * answers saved at the same moment). Returns the new entry.
 */
export async function moveAnswersToNewEntry(answerIds, date) {
  const entry = await createEntry(date);
  await endActiveEntry();
  for (const id of answerIds) {
    const a = await db.get('answers', id);
    const oldEntryId = a.entry_id;
    Object.assign(a, { entry_id: entry.id, day: entry.day, time: entry.time, updated_at: stamp() });
    await db.put('answers', a);
    await deleteEntryIfEmpty(oldEntryId);
  }
  return entry;
}

/** Remove several answers (soft delete); empty check-ins are removed too. */
export async function removeAnswers(answerIds) {
  const entryIds = new Set();
  for (const id of answerIds) {
    const a = await db.get('answers', id);
    Object.assign(a, { deleted: true, updated_at: stamp() });
    await db.put('answers', a);
    if (a.entry_id) entryIds.add(a.entry_id);
  }
  for (const e of entryIds) await deleteEntryIfEmpty(e);
}

async function deleteEntryIfEmpty(entryId) {
  const entry = await db.get('entries', entryId);
  if (!entry || entry.deleted) return;
  const left = (await db.getByDay('answers', entry.day)).filter((a) => a.entry_id === entryId && !a.deleted);
  const notesLeft = (await db.getByDay('notes', entry.day)).filter((n) => n.entry_id === entryId && !n.deleted);
  if (!left.length && !notesLeft.length) {
    Object.assign(entry, { deleted: true, updated_at: stamp() });
    await db.put('entries', entry);
  }
}

/** One check-in by id (or undefined) */
export async function getEntry(entryId) {
  return db.get('entries', entryId);
}

/** Delete a check-in and its answers (soft delete, kept for future sync). */
export async function deleteEntry(entryId) {
  const entry = await db.get('entries', entryId);
  Object.assign(entry, { deleted: true, updated_at: stamp() });
  await db.put('entries', entry);
  const answers = (await db.getByDay('answers', entry.day)).filter((a) => a.entry_id === entryId && !a.deleted);
  for (const a of answers) {
    Object.assign(a, { deleted: true, updated_at: stamp() });
    await db.put('answers', a);
  }
  const notes = (await db.getByDay('notes', entry.day)).filter((n) => n.entry_id === entryId && !n.deleted);
  for (const n of notes) await deleteNote(n.id);
  const active = await db.get('meta', 'active_entry');
  if (active && active.entryId === entryId) await endActiveEntry();
}

/** Days (e.g. "2026-12-20") that have at least one answer or note */
export async function getDaysWithEntries() {
  const [answers, notes] = await Promise.all([db.getAll('answers'), db.getAll('notes')]);
  return new Set([
    ...answers.filter((a) => !a.deleted && a.status === 'answered').map((a) => a.day),
    ...notes.filter((n) => !n.deleted).map((n) => n.day),
  ]);
}

/** Correct an existing answer's value. */
export async function updateAnswerValue(answerId, value) {
  const a = await db.get('answers', answerId);
  Object.assign(a, { value, updated_at: stamp() });
  await db.put('answers', a);
  return a;
}

/** Remove an answer (soft delete: kept but marked deleted). */
export async function removeAnswer(answerId) {
  const a = await db.get('answers', answerId);
  Object.assign(a, { deleted: true, updated_at: stamp() });
  await db.put('answers', a);
}

/**
 * Record that a question was skipped on a day.
 * status: "skipped" (ask again, at the end) or "skipped_day" (not today).
 * Only one skip record per question per day; repeated skips update it.
 */
export async function recordSkip(unit, day, status) {
  const existing = (await db.getByDay('answers', day)).find((a) =>
    !a.deleted && a.status !== 'answered' && a.category === unit.category && a.item === unit.item);
  if (existing) {
    Object.assign(existing, { status, time: stamp(), updated_at: stamp() });
    await db.put('answers', existing);
    return existing;
  }
  const record = {
    id: 'a-' + uuid(),
    user_id: await getUserId(),
    entry_id: null,
    day,
    time: stamp(),
    category: unit.category,
    item: unit.item,
    value: null,
    status,
    created_at: stamp(),
    updated_at: stamp(),
    deleted: false,
    schema_version: SCHEMA_VERSION,
  };
  await db.put('answers', record);
  return record;
}

// ---------- notes (Step 3b) ------------------------------------------------

/**
 * Save a new note. Like an answer, it joins the active check-in (5-minute
 * rule) or starts a new one (at `time` if the user changed the time).
 *   text        dictated (or empty) text
 *   source      "dictation" (text came from speech) or "typed"
 *   audio       { blob, mime, durationSec } or null
 */
export async function saveNote({ text = '', source = 'typed', audio = null, time = null } = {}) {
  const entry = (await getActiveEntry()) || (await createEntry(time));
  await touchActiveEntry(entry.id);
  const id = 'n-' + uuid();
  let audioId = null;
  if (audio && audio.blob && audio.blob.size) {
    audioId = 'au-' + uuid();
    await db.put('audio', {
      id: audioId, user_id: entry.user_id, note_id: id, day: entry.day,
      blob: audio.blob, mime: audio.mime || audio.blob.type || '', size: audio.blob.size,
      created_ms: now().getTime(), created_at: stamp(),
    });
  }
  const note = {
    id,
    user_id: entry.user_id,
    entry_id: entry.id,
    day: entry.day,
    // When it was said: now, unless the check-in's time was set by hand
    time: entry.time_overridden ? entry.time : stamp(),
    text,
    transcript_original: source === 'dictation' ? text : '',
    text_source: text ? source : (source === 'dictation' ? 'none' : 'typed'),
    language: APP_CONFIG.speechLanguage,
    audio_id: audioId,
    audio_mime: audioId ? (audio.mime || audio.blob.type || '') : null,
    audio_size: audioId ? audio.blob.size : 0,
    duration_s: audio ? Math.round(audio.durationSec || 0) : 0,
    audio_deleted: false,
    created_ms: now().getTime(),
    created_at: stamp(),
    updated_at: stamp(),
    deleted: false,
    schema_version: SCHEMA_VERSION,
  };
  await db.put('notes', note);
  return note;
}

/** One note by id (or undefined) */
export async function getNote(noteId) {
  return db.get('notes', noteId);
}

/** Change a note's text (auto-saved while typing). */
export async function updateNoteText(noteId, text) {
  const n = await db.get('notes', noteId);
  if (!n) return null;
  let source = n.text_source;
  if (source === 'dictation' || source === 'dictation_edited') {
    source = text === n.transcript_original ? 'dictation' : 'dictation_edited';
  } else if (text) {
    source = 'typed';
  }
  Object.assign(n, { text, text_source: source, updated_at: stamp() });
  await db.put('notes', n);
  return n;
}

/** Delete a note (soft delete) and its recording (removed for good). */
export async function deleteNote(noteId) {
  const n = await db.get('notes', noteId);
  if (!n || n.deleted) return;
  if (n.audio_id) await db.remove('audio', n.audio_id);
  Object.assign(n, { deleted: true, audio_id: null, updated_at: stamp() });
  await db.put('notes', n);
  if (n.entry_id) await deleteEntryIfEmpty(n.entry_id);
}

/** A note's recording: { blob, mime, size } or undefined */
export async function getAudio(audioId) {
  return audioId ? db.get('audio', audioId) : undefined;
}

/** Recordings older than `days` days (0 = all), optionally only those `allowed(audio)` */
async function recordingsOlderThan(days, allowed = () => true) {
  const cutoff = now().getTime() - days * 86400000;
  return (await db.getAll('audio')).filter((a) => (days === 0 || a.created_ms < cutoff) && allowed(a));
}

/** How many recordings are kept on this device, and their size: { count, bytes } */
export async function recordingStats(days = 0, allowed = undefined) {
  const list = await recordingsOlderThan(days, allowed);
  return { count: list.length, bytes: list.reduce((s, a) => s + (a.size || 0), 0) };
}

/**
 * Remove recordings older than `days` days (0 = all) from this device.
 * `allowed(audio)` limits it (e.g. only recordings already backed up).
 * The notes and their text are kept (marked audio_deleted).
 * Returns { count, bytes } removed.
 */
export async function deleteRecordingsOlderThan(days, allowed = undefined) {
  const list = await recordingsOlderThan(days, allowed);
  for (const a of list) {
    await db.remove('audio', a.id);
    const n = await db.get('notes', a.note_id);
    if (n && n.audio_id === a.id) {
      Object.assign(n, { audio_id: null, audio_deleted: true, updated_at: stamp() });
      await db.put('notes', n);
    }
  }
  return { count: list.length, bytes: list.reduce((s, a) => s + (a.size || 0), 0) };
}

// ---------- settings -------------------------------------------------------

/** A setting saved on this device (e.g. the Gemini key), or `fallback` */
export async function getSetting(name, fallback = null) {
  const row = await db.get('meta', 'setting:' + name);
  return row ? row.value : fallback;
}

export async function setSetting(name, value) {
  await db.put('meta', { key: 'setting:' + name, value });
}
