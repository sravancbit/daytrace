/* =========================================================================
   doctor-sheet.js — the one-page doctor talking points (bullets only).

   buildDoctorSheet(analysis, { ai, include, questions }) →
     { title, period, sections: [{ id, title, bullets, noteBullets }],
       also: [...], questions: [...], usedAi }

     ai        parsed AI reply (ai-prompt.js parseReply) or null.
               With a reply, its note bullets are merged into each section;
               without, the notes are quoted by date (keyword routing).
     include   ids of "few days" measures the owner chose to keep
     questions the owner's own questions (one string each)

   Order and wording rules: PROJECT_SPEC.md "Medication report" and
   js/config/report-config.js. The numbers come only from analysis.js;
   the AI never supplies numbers.
   ========================================================================= */

import { REPORT_SECTIONS, REPORT_RULES } from '../config/report-config.js';
import { parseDayKey, hourLabel } from '../logic/time.js';

/** "2026-12-24" → "24 Dec" */
export function shortDay(day) {
  return parseDayKey(day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

const daysWord = (n) => `${n} day${n === 1 ? '' : 's'}`;

function halfText(m, h) {
  // Describe a half by the side that changed: concerns if there were any, else good days
  const useConcern = m.first.concern > 0 || m.second.concern > 0;
  return useConcern ? { text: m.concernText, n: h.concern, of: h.n } : { text: m.goodText, n: h.good, of: h.n };
}

/** One measure → one bullet (or null when it goes into "No significant change") */
export function measureBullet(m) {
  switch (m.trend) {
    case 'steady_good':
      return `${m.label}: ${m.goodText} on ${m.goodDays} of ${m.n} days, steady throughout`;
    case 'steady_concern':
      return `${m.label}: ${m.concernText} on ${m.concernDays} of ${m.n} days, steady throughout`;
    case 'improving':
    case 'worsening': {
      const a = halfText(m, m.first), b = halfText(m, m.second);
      const word = m.trend === 'improving' ? 'improving' : 'getting worse';
      return `${m.label}: ${word} (${a.text} on ${a.n} of ${a.of} days at first, ${b.n} of ${b.of} days lately)`;
    }
    case 'few_days': {
      const parts = [];
      if (m.concernDays) parts.push(`${m.concernText} on ${m.concernDays}`);
      if (m.goodDays) parts.push(`${m.goodText} on ${m.goodDays}`);
      return `${m.label}: ${parts.join(', ') || 'mixed'} (only ${daysWord(m.n)} logged)`;
    }
    default:
      return null;
  }
}

const isConcern = (m) => m.trend === 'steady_concern' || m.trend === 'worsening'
  || (m.trend === 'few_days' && m.concernDays > 0);

function quote(n) {
  const max = REPORT_RULES.noteQuoteMax;
  const t = n.text.length > max ? `${n.text.slice(0, max - 1).trimEnd()}…` : n.text;
  return `${shortDay(n.day)}: “${t}”`;
}

function sectionBullets(section, analysis, include) {
  const measures = analysis.measures.filter((m) => m.section === section.id);
  const shown = measures.filter((m) => m.trend !== 'few_days' || include.includes(m.id));
  const withText = shown.filter((m) => measureBullet(m));
  const concerns = withText.filter(isConcern);
  const good = withText.filter((m) => !isConcern(m));
  const ordered = section.concernFirst ? [...concerns, ...good] : [...good, ...concerns];
  const bullets = ordered.map(measureBullet);

  // Rare but pronounced answers, always with their dates (e.g. a meltdown)
  for (const m of shown) {
    if (!m.pronounced.length) continue;
    const byLabel = {};
    for (const p of m.pronounced) (byLabel[p.label] = byLabel[p.label] || []).push(shortDay(p.day));
    for (const [label, days] of Object.entries(byLabel)) bullets.push(`${m.label} – ${label}: ${days.join(', ')}`);
  }

  if (section.id === 'wear_off' && analysis.wearOffTime.n) {
    const w = analysis.wearOffTime;
    const range = w.earliest !== w.latest ? ` (between ${hourLabel(w.earliest)} and ${hourLabel(w.latest)})` : '';
    bullets.push(`Usually wears off around ${hourLabel(w.typicalHour)}${range}`);
  }
  if (section.id === 'physical') {
    const s = analysis.symptoms.filter((x) => x.days >= REPORT_RULES.symptomMinDays);
    if (s.length) bullets.push(`Symptoms on ${REPORT_RULES.symptomMinDays}+ days: ${s.map((x) => `${x.label.toLowerCase()} (${daysWord(x.days)})`).join(', ')}`);
  }

  const same = measures.filter((m) => m.trend === 'no_change').map((m) => m.label);
  if (same.length) bullets.push(`No significant change: ${same.join(', ')}`);
  if (!bullets.length) bullets.push('Not enough logged yet');
  return bullets;
}

export function buildDoctorSheet(analysis, { ai = null, include = [], questions = [] } = {}) {
  const p = analysis.period;
  const sections = REPORT_SECTIONS.map((s) => ({
    id: s.id,
    title: s.title,
    bullets: sectionBullets(s, analysis, include),
    noteBullets: ai
      ? (ai[s.id] || [])
      : analysis.notes.filter((n) => n.section === s.id).map(quote),
  }));
  const also = ai ? (ai.also || []) : analysis.notes.filter((n) => !n.section).map(quote);
  const fromNotes = ai ? (ai.questions || []) : analysis.noteQuestions.map((q) => q.text);
  const own = questions.map((q) => q.trim()).filter(Boolean);
  const ownLow = own.map((q) => q.toLowerCase());
  return {
    title: 'DayTrace',
    period: `${shortDay(p.from)} – ${shortDay(p.to)} · ${p.loggedDays} of ${p.dayList.length} days logged`,
    sections,
    also,
    questions: [...own, ...fromNotes.filter((q) => !ownLow.includes(q.trim().toLowerCase()))],
    usedAi: !!ai,
  };
}
