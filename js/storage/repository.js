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
  const [entries, answers] = await Promise.all([db.getByDay('entries', day), db.getByDay('answers', day)]);
  return {
    entries: entries.filter((e) => !e.deleted),
    answers: answers.filter((a) => !a.deleted),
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
  if (!left.length) {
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
  const active = await db.get('meta', 'active_entry');
  if (active && active.entryId === entryId) await endActiveEntry();
}

/** Days (e.g. "2026-12-20") that have at least one check-in with answers */
export async function getDaysWithEntries() {
  const answers = await db.getAll('answers');
  return new Set(answers.filter((a) => !a.deleted && a.status === 'answered').map((a) => a.day));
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
