/* =========================================================================
   report-data.js — reads the logged days for a report, and keeps the
   report's saved state on this device.

   Saved (settings store, this device only):
     report_last           { id, from, to, aiReply, include }  — reopened on the Report tab
     report_questions      the owner's own questions (text, one per line)
     report_snapshot:<id>  the full analysis of a run (the baseline for later weeks)
   ========================================================================= */

import * as repo from '../storage/repository.js';
import { daysBetween } from './analysis.js';
import { now, dayKey, toLocalISO } from '../logic/time.js';

/** { "2026-12-20": { answers, notes } } for every day from…to */
export async function loadDays(from, to) {
  const days = {};
  for (const day of daysBetween(from, to)) days[day] = await repo.getDay(day);
  return days;
}

/** The first day with anything logged, or today */
export async function firstLoggedDay() {
  const all = [...(await repo.getDaysWithEntries())].sort();
  return all[0] || dayKey(now());
}

/** A report id from the current time: "2027-01-01_19-30" (also the Drive file prefix) */
export function newReportId() {
  return toLocalISO(now()).slice(0, 16).replace('T', '_').replace(':', '-');
}

export const getLast = () => repo.getSetting('report_last', null);
export const setLast = (value) => repo.setSetting('report_last', value);
export const getQuestions = () => repo.getSetting('report_questions', '');
export const setQuestions = (text) => repo.setSetting('report_questions', text);
export const saveSnapshot = (id, analysis) => repo.setSetting(`report_snapshot:${id}`, analysis);
export const getSnapshot = (id) => repo.getSetting(`report_snapshot:${id}`, null);

/** The owner's questions as a list (blank lines dropped) */
export const questionList = (text) => String(text || '').split('\n').map((q) => q.trim()).filter(Boolean);
