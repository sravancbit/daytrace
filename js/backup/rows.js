/* =========================================================================
   rows.js — turns saved records into backup rows and day files.

   Pure logic (no network, no database). Each row has ids AND readable
   labels, e.g. category "focus" + category_label "Focus",
   value "scattered" + value_label "Scattered", so the sheet is easy to
   read now and to analyse later (MVP2).

   Column names must match apps-script/Code.gs (TABS).
   ========================================================================= */

import { CATEGORIES } from '../config/categories.js';
import { getUnit } from '../logic/questions.js';
import { formatValue, isAdverseValue } from '../logic/day-view.js';

const unitOf = (a) => getUnit(a.item ? `${a.category}.${a.item}` : a.category);
const categoryLabel = (id) => (CATEGORIES.find((c) => c.id === id) || {}).label || id;

export function entryRow(e) {
  return {
    id: e.id, day: e.day, time: e.time, time_set_manually: !!e.time_overridden, deleted: !!e.deleted,
    created_at: e.created_at, updated_at: e.updated_at, user_id: e.user_id, schema_version: e.schema_version,
  };
}

export function answerRow(a) {
  const unit = unitOf(a);
  const parent = unit && unit.parentKey ? getUnit(unit.parentKey) : null;
  const answered = a.status === 'answered' && unit;
  return {
    id: a.id, day: a.day, time: a.time, entry_id: a.entry_id || '',
    category: a.category,
    category_label: categoryLabel(parent ? parent.category : a.category),
    item: a.item || '',
    question: unit ? unit.prompt : '',
    value: a.value === null || a.value === undefined ? '' : (Array.isArray(a.value) ? a.value.join(',') : a.value),
    value_label: answered ? formatValue(unit, a.value) : '',
    status: a.status,
    concern: answered && !Array.isArray(a.value) ? isAdverseValue(unit, a.value) : false,
    deleted: !!a.deleted,
    created_at: a.created_at, updated_at: a.updated_at, user_id: a.user_id, schema_version: a.schema_version,
  };
}

/** Note row (audio file columns are filled in by the script when the recording is uploaded) */
export function noteRow(n) {
  return {
    id: n.id, day: n.day, time: n.time, entry_id: n.entry_id || '',
    text: n.text, transcript_original: n.transcript_original || '', text_source: n.text_source,
    language: n.language || '', duration_s: n.duration_s || 0,
    has_recording: !!(n.audio_id || n.audio_deleted), recording_deleted_on_phone: !!n.audio_deleted,
    deleted: !!n.deleted,
    created_at: n.created_at, updated_at: n.updated_at, user_id: n.user_id, schema_version: n.schema_version,
  };
}

export const ROW_BUILDERS = { entries: entryRow, answers: answerRow, notes: noteRow };

/** "audio/mp4" → "m4a" */
export function audioExtension(mime = '') {
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'm4a';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('wav')) return 'wav';
  return 'bin';
}

/**
 * Recording file name: date_time_type_id, e.g.
 * "2026-12-20_08-15-32_voice-note_a1b2c3.m4a" (time = when the note was made, local time)
 */
export function audioFileName(note, mime) {
  const hhmmss = note.time.slice(11, 19).replace(/:/g, '-');
  const shortId = note.id.replace(/^n-/, '').replace(/[^a-z0-9]/gi, '').slice(0, 6);
  return `${note.day}_${hhmmss}_voice-note_${shortId}.${audioExtension(mime)}`;
}

/**
 * The day file (2026-12-20_day-log.json): that day's check-ins, answers
 * and notes (deleted ones left out), readable and complete.
 */
export function dayFileContent(day, { entries, answers, notes }) {
  return JSON.stringify({
    day,
    generated_by: 'DayTrace',
    entries: entries.filter((e) => !e.deleted).map(entryRow),
    answers: answers.filter((a) => !a.deleted).map(answerRow),
    notes: notes.filter((n) => !n.deleted).map(noteRow),
  }, null, 2);
}
