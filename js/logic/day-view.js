/* =========================================================================
   day-view.js — turns a day's saved records into what the day view shows.

   Pure logic (no screen, no database). Two kinds of question
   (frequency in categories.js):
     daily       answered once, then only edited → one "Daily" tile with
                 the latest answer for each question (no time shown)
     repeatable  answered several times a day → one card per time they
                 were answered (per check-in), with the time
   Notes (voice / typed) get their own card among the repeatable cards.

   Lines merge follow-ups, e.g. "Sleep: 4 Good (7 h)",
   "Physical: Noticeable (Headache, Dry mouth)". A line is adverse (a
   concern) when its answer has `adverse: true` in categories.js.
   ========================================================================= */

import { topLevelUnits, followUpsOf, stateOf, isCaptured, isRelevant, isRepeatable } from './questions.js';
import { hourLabel } from './time.js';

function optionLabel(unit, v) {
  const o = unit.options.find((x) => x.id === v);
  return o ? o.label : String(v);
}

/** Readable text for an answer value */
export function formatValue(unit, value) {
  if (Array.isArray(value)) return value.map((v) => optionLabel(unit, v)).join(', ');
  if (unit.type === 'hour' && typeof value === 'number') return hourLabel(value);
  return optionLabel(unit, value);
}

/** Is this answer value marked as a concern in categories.js? */
export function isAdverseValue(unit, value) {
  return !!unit.options.find((o) => o.id === value)?.adverse;
}

export const dailyUnits = () => topLevelUnits().filter((u) => !isRepeatable(u));
export const repeatableUnits = () => topLevelUnits().filter(isRepeatable);

/**
 * Summary lines [{ key, label, text, adverse }] for the given questions,
 * using the latest answer of each in `answers`.
 * Physical symptoms are a concern only via the physical level
 * (Noticeable / Strong), as agreed.
 */
export function linesFor(units, answers) {
  const lines = [];
  for (const unit of units) {
    const s = stateOf(unit, answers);
    if (s.status !== 'answered') continue;
    const value = s.answer.value;
    let adverse = isAdverseValue(unit, value);
    const extras = [];
    for (const f of followUpsOf(unit.key)) {
      const fs = stateOf(f, answers);
      if (fs.status !== 'answered' || !f.showIf(value)) continue;
      extras.push(formatValue(f, fs.answer.value) + (f.key === 'sleep_hours' ? ' h' : ''));
      if (f.type !== 'multi' && isAdverseValue(f, fs.answer.value)) adverse = true;
    }
    const text = formatValue(unit, value) + (extras.length ? ` (${extras.join('; ')})` : '');
    lines.push({ key: unit.key, label: unit.label, text, adverse });
  }
  return lines;
}

/** Lines for every question answered in a set of answers (e.g. one check-in) */
export const entryLines = (answers) => linesFor(topLevelUnits(), answers);

/** The "Daily" tile: latest answer of each once-a-day question */
export function dailyTile(dayAnswers) {
  const lines = linesFor(dailyUnits(), dayAnswers);
  return { lines, adverse: lines.filter((l) => l.adverse) };
}

/**
 * Cards for repeatable answers: one per check-in, earliest first.
 * Each: { entry, clock: "08:12", lines, adverse }. Only repeatable answers
 * are shown; check-ins without any are left out.
 */
export function repeatableCards(entries, answers) {
  return [...entries]
    .sort((a, b) => (a.time < b.time ? -1 : 1))
    .map((entry) => {
      const lines = linesFor(repeatableUnits(), answers.filter((a) => a.entry_id === entry.id));
      return { kind: 'answers', entry, time: entry.time, clock: entry.time.slice(11, 16), lines, adverse: lines.filter((l) => l.adverse) };
    })
    .filter((card) => card.lines.length > 0);
}

/** Note cards: { kind: 'note', note, time, clock }. Notes are never concerns. */
export function noteCards(notes) {
  return notes.map((note) => ({ kind: 'note', note, time: note.time, clock: note.time.slice(11, 16) }));
}

/** "Through the day": answer cards and note cards together, earliest first */
export function throughTheDay(entries, answers, notes = []) {
  return [...repeatableCards(entries, answers), ...noteCards(notes)]
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : (a.kind === 'note' ? 1 : -1)));
}

/**
 * Questions not captured yet on the day: [{ unit, status }]
 * Unanswered first, then skipped / not today last.
 */
export function notCaptured(answers) {
  const fresh = [], skipped = [];
  for (const unit of topLevelUnits()) {
    if (!isRelevant(unit, answers) || isCaptured(unit, answers)) continue;
    const { status } = stateOf(unit, answers);
    (status === 'pending' ? fresh : skipped).push({ unit, status });
  }
  return [...fresh, ...skipped];
}

function skippedOnDay(unit, dayAnswers) {
  const { status } = stateOf(unit, dayAnswers);
  return !isCaptured(unit, dayAnswers) && (status === 'skipped' || status === 'skipped_day');
}

/**
 * Questions shown when editing one repeatable card:
 *   answeredHere  answered in that check-in (usual order)
 *   others        the other repeatable questions, so they can be added
 *   skipped       repeatable questions skipped that day — LAST
 */
export function cardEditorUnits(entryAnswers, dayAnswers) {
  const answeredHere = repeatableUnits().filter((u) => stateOf(u, entryAnswers).status === 'answered');
  const rest = repeatableUnits().filter((u) => !answeredHere.includes(u));
  return {
    answeredHere,
    others: rest.filter((u) => !skippedOnDay(u, dayAnswers)),
    skipped: rest.filter((u) => skippedOnDay(u, dayAnswers)),
  };
}

/** Questions shown when editing the Daily tile: skipped ones LAST */
export function dailyEditorUnits(dayAnswers) {
  const units = dailyUnits().filter((u) => isRelevant(u, dayAnswers));
  return {
    main: units.filter((u) => !skippedOnDay(u, dayAnswers)),
    skipped: units.filter((u) => skippedOnDay(u, dayAnswers)),
  };
}
