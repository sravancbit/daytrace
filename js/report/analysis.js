/* =========================================================================
   analysis.js — turns the logged days into report findings.

   Pure logic: no screen code, no database code (easy to test).
   Rules and thresholds come from js/config/report-config.js.

   analyse({ from, to, days }) where days = { "2026-12-20": { answers, notes } }
   returns {
     period:      { from, to, dayList, loggedDays }
     completeness [{ day, answers, notes, medication }]   one per day
     excludedDays days left out of trends (medication not taken)
     medication   { takenDays, notTakenDays, usualHour, earliest, latest }
     measures     [{ id, label, section, trend, n, goodDays, concernDays,
                     first, second, perDay, pronounced, bands, check }]
     symptoms     [{ id, label, days }]
     wearOffTime  { typicalHour, earliest, latest, n }
     notes        [{ id, day, time, text, section }]
     noteQuestions [{ day, text }]
     checkList    measures with too few days but something pronounced
   }
   ========================================================================= */

import {
  REPORT_RULES as R, REPORT_MEASURES, REPORT_SECTIONS,
  SYMPTOMS_CATEGORY, WEAR_OFF_TIME_CATEGORY, MEDICATION_CATEGORY, NOTE_QUESTION_STARTS,
} from '../config/report-config.js';
import { getUnit } from '../logic/questions.js';
import { addDays } from '../logic/time.js';

export const TREND_LABELS = {
  steady_good: 'Steady – good',
  steady_concern: 'Steady – concern',
  improving: 'Improving',
  worsening: 'Getting worse',
  no_change: 'No significant change',
  few_days: 'Few days logged',
  no_data: 'Not logged',
};

const same = (a, b) => String(a) === String(b);

/** "2026-12-20" … "2026-12-23" → every day in between, inclusive */
export function daysBetween(from, to) {
  const list = [];
  for (let d = from; d <= to && list.length < 400; d = addDays(d, 1)) list.push(d);
  return list;
}

/** Hour (0–23) of a stored local time like "2026-12-20T14:05:00+05:30" */
export const hourOf = (iso) => Number(String(iso).slice(11, 13));

function unitFor(m) {
  return getUnit(m.item ? `${m.category}.${m.item}` : m.category);
}

/** Option label for a value of a question, e.g. ('focus', 'locked_in') → "Locked in" */
export function optionLabel(unit, value) {
  const o = unit && unit.options.find((x) => same(x.id, value));
  return o ? o.label : String(value);
}

/** One answer's score: +1 good, 0 neutral, −1 concern, null = not data */
export function scoreAnswer(measure, value) {
  if ((measure.ignore || []).some((x) => same(x, value))) return null;
  const opt = unitFor(measure).options.find((o) => same(o.id, value));
  if (opt && opt.adverse) return -1;
  if ((measure.good || []).some((x) => same(x, value))) return 1;
  return 0;
}

const answered = (answers) => answers.filter((a) => a.status === 'answered' && !a.deleted);
const byTime = (a, b) => (a.created_ms || 0) - (b.created_ms || 0) || String(a.time).localeCompare(String(b.time));

/** Answers of one question on one day. Once-a-day questions: the latest only. */
function answersOf(category, item, dayAnswers) {
  const list = answered(dayAnswers)
    .filter((a) => a.category === category && (a.item || null) === (item || null))
    .sort(byTime);
  const unit = getUnit(item ? `${category}.${item}` : category);
  if (unit && unit.frequency !== 'repeatable') return list.slice(-1);
  return list;
}

function classify(score) {
  if (score >= R.dayThreshold) return 'good';
  if (score <= -R.dayThreshold) return 'concern';
  return 'neutral';
}

function halfStats(perDay) {
  const n = perDay.length;
  const avg = n ? perDay.reduce((s, d) => s + d.score, 0) / n : 0;
  return {
    n, avg,
    good: perDay.filter((d) => d.cls === 'good').length,
    concern: perDay.filter((d) => d.cls === 'concern').length,
  };
}

/** The trend label for a list of day results (ordered by day) */
export function trendOf(perDay) {
  const n = perDay.length;
  if (!n) return 'no_data';
  if (n < R.minDays) return 'few_days';
  const half = Math.floor(n / 2);
  const first = halfStats(perDay.slice(0, half));
  const second = halfStats(perDay.slice(n - half));
  const change = second.avg - first.avg;
  if (change >= R.trendChange - 1e-9) return 'improving';
  if (change <= -R.trendChange + 1e-9) return 'worsening';
  const all = halfStats(perDay);
  if (all.good / n >= R.steadyShare) return 'steady_good';
  if (all.concern / n >= R.steadyShare) return 'steady_concern';
  return 'no_change';
}

function bandOf(hour) {
  let band = R.timeBands[0];
  for (const b of R.timeBands) if (hour >= b.from) band = b;
  return band;
}

function analyseMeasure(m, includedDays, days) {
  const unit = unitFor(m);
  const perDay = [];
  const pronounced = [];
  const bands = R.timeBands.map((b) => ({ id: b.id, label: b.label, count: 0, good: 0, concern: 0 }));
  for (const day of includedDays) {
    const list = answersOf(m.category, m.item, (days[day] || {}).answers || []);
    const scored = list.map((a) => ({ a, s: scoreAnswer(m, a.value) })).filter((x) => x.s !== null);
    if (!scored.length) continue;
    const score = scored.reduce((s, x) => s + x.s, 0) / scored.length;
    perDay.push({
      day, score, cls: classify(score), count: scored.length,
      values: scored.map((x) => optionLabel(unit, x.a.value)),
    });
    for (const { a } of scored) {
      if ((m.pronounced || []).some((p) => same(p, a.value))) pronounced.push({ day, label: optionLabel(unit, a.value) });
    }
    if (unit.frequency === 'repeatable') {
      for (const { a, s } of scored) {
        const b = bands.find((x) => x.id === bandOf(hourOf(a.time)).id);
        b.count += 1;
        if (s > 0) b.good += 1;
        if (s < 0) b.concern += 1;
      }
    }
  }
  const n = perDay.length;
  const half = Math.floor(n / 2);
  const trend = trendOf(perDay);
  const all = halfStats(perDay);
  return {
    id: m.id, label: m.label, section: m.section, goodText: m.goodText, concernText: m.concernText,
    repeatable: unit.frequency === 'repeatable',
    trend, n, goodDays: all.good, concernDays: all.concern,
    first: halfStats(perDay.slice(0, half)), second: halfStats(perDay.slice(n - half)),
    perDay, pronounced,
    bands: unit.frequency === 'repeatable' ? bands : null,
    // Too few days, but something stood out: the owner decides (never dropped silently)
    check: trend === 'few_days' && (all.good > 0 || all.concern > 0 || pronounced.length > 0),
  };
}

function median(list) {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
}

/** Which doctor-sheet section a note belongs to (most keyword hits), or null */
export function sectionForNote(text) {
  const t = String(text || '').toLowerCase();
  let best = null, bestHits = 0;
  for (const s of REPORT_SECTIONS) {
    const hits = s.keywords.filter((k) => t.includes(k)).length;
    if (hits > bestHits) { best = s.id; bestHits = hits; }
  }
  return best;
}

/** Sentences in a note that look like a question for the doctor */
export function questionsInNote(text) {
  const sentences = String(text || '').match(/[^.?!\n]+[.?!]?/g) || [];
  return sentences.map((s) => s.trim()).filter((s) => {
    const low = s.toLowerCase();
    return s.length > 3 && (s.endsWith('?') || NOTE_QUESTION_STARTS.some((p) => low.startsWith(p)));
  });
}

export function analyse({ from, to, days }) {
  const dayList = daysBetween(from, to);
  const latest = (day, category) => answersOf(category, null, (days[day] || {}).answers || []).slice(-1)[0];

  // ---- medication and completeness
  const completeness = dayList.map((day) => {
    const d = days[day] || { answers: [], notes: [] };
    const med = latest(day, MEDICATION_CATEGORY);
    return {
      day,
      answers: answered(d.answers || []).length,
      notes: (d.notes || []).filter((n) => !n.deleted).length,
      medication: med ? (med.value === 'not_taken' ? 'not_taken' : 'taken') : null,
      medicationHour: med && med.value !== 'not_taken' ? Number(med.value) : null,
    };
  });
  const excludedDays = R.excludeDaysWithoutMedication
    ? completeness.filter((c) => c.medication === 'not_taken').map((c) => c.day) : [];
  const includedDays = dayList.filter((d) => !excludedDays.includes(d));
  const hours = completeness.filter((c) => c.medicationHour !== null).map((c) => c.medicationHour);
  const medication = {
    takenDays: completeness.filter((c) => c.medication === 'taken').length,
    notTakenDays: completeness.filter((c) => c.medication === 'not_taken').map((c) => c.day),
    usualHour: median(hours),
    earliest: hours.length ? Math.min(...hours) : null,
    latest: hours.length ? Math.max(...hours) : null,
  };

  // ---- measures
  const measures = REPORT_MEASURES.map((m) => analyseMeasure(m, includedDays, days));

  // ---- symptoms: on how many days each was mentioned
  const symptomUnit = getUnit(SYMPTOMS_CATEGORY);
  const symptomDays = {};
  for (const day of includedDays) {
    const seen = new Set();
    for (const a of answersOf(SYMPTOMS_CATEGORY, null, (days[day] || {}).answers || [])) {
      for (const v of [].concat(a.value || [])) seen.add(v);
    }
    for (const v of seen) (symptomDays[v] = symptomDays[v] || []).push(day);
  }
  const symptoms = Object.entries(symptomDays)
    .map(([id, list]) => ({ id, label: optionLabel(symptomUnit, id), days: list.length, dayList: list }))
    .sort((a, b) => b.days - a.days || a.label.localeCompare(b.label));

  // ---- wear-off time
  const offHours = includedDays.map((d) => latest(d, WEAR_OFF_TIME_CATEGORY)).filter(Boolean).map((a) => Number(a.value));
  const wearOffTime = {
    typicalHour: median(offHours), n: offHours.length,
    earliest: offHours.length ? Math.min(...offHours) : null,
    latest: offHours.length ? Math.max(...offHours) : null,
  };

  // ---- notes (all days, including days without medication: notes always matter)
  const notes = [];
  for (const day of dayList) {
    for (const n of ((days[day] || {}).notes || [])) {
      if (n.deleted || !String(n.text || '').trim()) continue;
      notes.push({ id: n.id, day, time: n.time, text: n.text.trim(), section: sectionForNote(n.text) });
    }
  }
  notes.sort((a, b) => String(a.time).localeCompare(String(b.time)));
  const noteQuestions = notes.flatMap((n) => questionsInNote(n.text).map((text) => ({ day: n.day, text })));

  return {
    version: 1,
    period: {
      from, to, dayList,
      loggedDays: completeness.filter((c) => c.answers || c.notes).length,
    },
    completeness, excludedDays, medication, measures, symptoms, wearOffTime, notes, noteQuestions,
    checkList: measures.filter((m) => m.check).map((m) => m.id),
  };
}
