/* =========================================================================
   day-view.js — turns a day's saved records into a timeline.

   Pure logic (no screen, no database), used by the Calendar screen and
   the Log screen's "All done" view:
     - one card per check-in, sorted by time
     - one line per question; follow-ups merged in, e.g.
       "Sleep: 4 Good (7 h)", "Physical: Noticeable (Headache, Dry mouth)"
     - which lines are adverse (concerns), from `adverse: true` in categories.js
     - what is not captured yet that day
   ========================================================================= */

import { topLevelUnits, followUpsOf, stateOf, isCaptured, isRelevant } from './questions.js';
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

/**
 * Summary lines for one check-in's answers: [{ key, label, text, adverse }]
 * Physical symptoms are a concern only when the physical level is
 * (Noticeable / Strong), as agreed.
 */
export function entryLines(entryAnswers) {
  const lines = [];
  for (const unit of topLevelUnits()) {
    const s = stateOf(unit, entryAnswers);
    if (s.status !== 'answered') continue;
    const value = s.answer.value;
    let adverse = isAdverseValue(unit, value);
    const extras = [];
    for (const f of followUpsOf(unit.key)) {
      const fs = stateOf(f, entryAnswers);
      if (fs.status !== 'answered' || !f.showIf(value)) continue;
      extras.push(formatValue(f, fs.answer.value) + (f.key === 'sleep_hours' ? ' h' : ''));
      if (f.type !== 'multi' && isAdverseValue(f, fs.answer.value)) adverse = true;
    }
    const text = formatValue(unit, value) + (extras.length ? ` (${extras.join('; ')})` : '');
    lines.push({ key: unit.key, label: unit.label, text, adverse });
  }
  return lines;
}

/**
 * Timeline cards for a day, earliest first.
 * Each: { entry, clock: "08:12", lines, adverse (lines that are concerns) }
 * Check-ins with no remaining answers are left out.
 */
export function buildTimeline(entries, answers) {
  return [...entries]
    .sort((a, b) => (a.time < b.time ? -1 : 1))
    .map((entry) => {
      const lines = entryLines(answers.filter((a) => a.entry_id === entry.id));
      return { entry, clock: entry.time.slice(11, 16), lines, adverse: lines.filter((l) => l.adverse) };
    })
    .filter((card) => card.lines.length > 0);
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

/**
 * Questions shown when updating one check-in:
 *   1. the questions answered in that check-in (in the usual order)
 *   2. then the day's skipped questions, LAST, so they can be answered now
 */
export function editorUnits(entryAnswers, dayAnswers) {
  const answeredHere = topLevelUnits().filter((u) => stateOf(u, entryAnswers).status === 'answered');
  const here = new Set(answeredHere.map((u) => u.key));
  const skipped = topLevelUnits().filter((u) => {
    if (here.has(u.key) || !isRelevant(u, dayAnswers) || isCaptured(u, dayAnswers)) return false;
    const { status } = stateOf(u, dayAnswers);
    return status === 'skipped' || status === 'skipped_day';
  });
  return { answeredHere, skipped };
}
