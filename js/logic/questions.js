/* =========================================================================
   questions.js — decides WHICH questions to ask and in WHAT order.

   Pure logic: no screen code, no database code, so it is easy to test.

   A "unit" is one answerable question on screen:
     - each category (e.g. focus)                → one unit
     - each autistic trait                       → one unit each
     - each follow-up (sleep hours, symptoms,
       wear-off time)                            → one unit, shown inline
                                                   under its parent
   ========================================================================= */

import { CATEGORIES } from '../config/categories.js';
import { APP_CONFIG } from '../config/app-config.js';
import { dayKey } from './time.js';

// When a follow-up is shown, based on the parent's answer value
const FOLLOW_UP_RULES = {
  sleep_hours: () => true,
  physical_symptoms: (v) => v !== 'none',
  wear_off_time: (v) => v !== 'not_yet',
};

// Which hours each hour-type question shows up front
const HOUR_RANGES = {
  medication: APP_CONFIG.medicationHours,
  wear_off_time: APP_CONFIG.wearOffHours,
};

function hourList({ first, last }) {
  const main = [];
  for (let h = first; h <= last; h++) main.push(h);
  const other = [];
  for (let i = 1; i < 24 - main.length + 1; i++) other.push((last + i) % 24);
  return { main, other };
}

function buildUnits() {
  const units = [];
  for (const c of CATEGORIES) {
    if (c.type === 'group') {
      for (const it of c.items) {
        units.push({
          key: `${c.id}.${it.id}`, category: c.id, item: it.id, label: it.label,
          prompt: it.label, groupPrompt: c.question, type: 'single', options: it.options, when: c.when,
          frequency: c.frequency,
        });
      }
      continue;
    }
    const unit = {
      key: c.id, category: c.id, item: null, label: c.label, prompt: c.question,
      type: c.type, options: c.options || [], when: c.when, frequency: c.frequency,
    };
    if (c.type === 'hour') unit.hours = hourList(HOUR_RANGES[c.id]);
    units.push(unit);

    if (c.followUp) {
      const f = c.followUp;
      const fu = {
        key: f.id, category: f.id, item: null, label: f.question, prompt: f.question,
        type: f.type, options: f.options || [], when: c.when, frequency: c.frequency,
        parentKey: c.id, showIf: FOLLOW_UP_RULES[f.id] || (() => true),
      };
      if (f.type === 'hour') fu.hours = hourList(HOUR_RANGES[f.id]);
      units.push(fu);
    }
  }
  return units;
}

/** Every unit, in the order of categories.js */
export const UNITS = buildUnits();

export const getUnit = (key) => UNITS.find((u) => u.key === key);

/** Main questions (not follow-ups) */
export const topLevelUnits = () => UNITS.filter((u) => !u.parentKey);

/** Follow-ups that belong to a question */
export const followUpsOf = (key) => UNITS.filter((u) => u.parentKey === key);

/** True for questions that can be answered several times a day */
export const isRepeatable = (unit) => unit.frequency === 'repeatable';

// ---------- state of a question on a day ----------------------------------

const matches = (unit) => (a) => a.category === unit.category && a.item === unit.item;

/**
 * State of one question given the day's answers:
 *   { status: 'answered' | 'skipped' | 'skipped_day' | 'pending', answer }
 * The most recent answer wins; an answer always beats a skip.
 */
export function stateOf(unit, answers) {
  const mine = answers.filter(matches(unit));
  const answered = mine.filter((a) => a.status === 'answered')
    .sort((x, y) => (y.created_ms || 0) - (x.created_ms || 0));
  if (answered.length) return { status: 'answered', answer: answered[0] };
  const skip = mine.find((a) => a.status === 'skipped_day') || mine.find((a) => a.status === 'skipped');
  return skip ? { status: skip.status, answer: null } : { status: 'pending', answer: null };
}

/** True when the question's information is captured for the day. */
export function isCaptured(unit, answers) {
  const s = stateOf(unit, answers);
  if (s.status !== 'answered') return false;
  if (unit.key === 'wear_off' && s.answer.value === 'not_yet') return false;
  return true;
}

/** Medication answer for the day: an hour number, 'not_taken', or null. */
export function medicationValue(answers) {
  const s = stateOf(getUnit('medication'), answers);
  return s.status === 'answered' ? s.answer.value : null;
}

/** Hour (possibly fractional) from which evening questions appear on `day`. */
export function eveningStartHour(answers) {
  const med = medicationValue(answers);
  const base = APP_CONFIG.eveningStartHour;
  if (typeof med === 'number') return Math.min(base, med + APP_CONFIG.wearOffHoursAfterMedication);
  return base;
}

/** Are evening questions due on `day` at time `nowDate`? Past and future days: always. */
export function isEvening(day, nowDate, answers) {
  const today = dayKey(nowDate);
  if (day !== today) return true;
  return nowDate.getHours() + nowDate.getMinutes() / 60 >= eveningStartHour(answers);
}

/** Does this question apply on this day at all? */
export function isRelevant(unit, answers) {
  // Medication not taken → no wear-off questions
  if ((unit.key === 'wear_off' || unit.key === 'wear_off_time') && medicationValue(answers) === 'not_taken') return false;
  return true;
}

/** Is this question due now (relevant + right time of day)? */
export function isDue(unit, day, nowDate, answers) {
  if (!isRelevant(unit, answers)) return false;
  if (unit.when === 'evening') return isEvening(day, nowDate, answers);
  return true;
}

// ---------- building the list of questions to ask -------------------------

/**
 * Questions to ask now, in order.
 *   mode 'due':   unanswered questions first (in categories.js order), then
 *                 previously skipped ones LAST. "Not today" ones never.
 *   mode 'again': the repeatable questions again, as new readings ("Answer again").
 */
export function buildQueue(day, answers, nowDate, mode = 'due') {
  const tops = topLevelUnits();
  if (mode === 'again') return tops.filter(isRepeatable);

  const fresh = [], skipped = [];
  for (const u of tops) {
    if (!isDue(u, day, nowDate, answers) || isCaptured(u, answers)) continue;
    const { status } = stateOf(u, answers);
    if (status === 'skipped_day') continue;
    (status === 'skipped' ? skipped : fresh).push(u);
  }
  return [...fresh, ...skipped];
}

/** Split a list into screens of `size` questions. */
export function paginate(units, size = APP_CONFIG.questionsPerPage) {
  const pages = [];
  for (let i = 0; i < units.length; i += size) pages.push(units.slice(i, i + size));
  return pages;
}

/** Counts for the "All done" screen */
export function daySummary(day, answers, nowDate) {
  const tops = topLevelUnits().filter((u) => isRelevant(u, answers));
  let skipped = 0, pendingDue = 0, laterToday = 0;
  for (const u of tops) {
    if (isCaptured(u, answers)) continue;
    const { status } = stateOf(u, answers);
    if (status === 'skipped_day') continue;
    if (!isDue(u, day, nowDate, answers)) laterToday++;
    else if (status === 'skipped') skipped++;
    else pendingDue++;
  }
  return { skipped, pendingDue, laterToday };
}
