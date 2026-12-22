/* =========================================================================
   report-view.js — draws the report as HTML.

   renderDoctorSheet(sheet)              the one-page talking points
   renderAnalysis(analysis, include)     "My analysis" (self-analysis baseline)
   standaloneHtml(title, bodyHtml)       a complete file for Drive (own styles)

   No data logic here: the content comes from js/report/.
   ========================================================================= */

import { esc } from './question-view.js';
import { TREND_LABELS } from '../report/analysis.js';
import { shortDay } from '../report/doctor-sheet.js';
import { REPORT_SECTIONS } from '../config/report-config.js';
import { hourLabel } from '../logic/time.js';

const list = (items, cls = '') => (items.length
  ? `<ul${cls ? ` class="${cls}"` : ''}>${items.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '');

// ---------- doctor sheet ---------------------------------------------------

export function renderDoctorSheet(sheet) {
  let n = 0;
  const sections = sheet.sections.map((s) => `
    <section class="rs-section" data-section="${s.id}">
      <h3>${++n}. ${esc(s.title)}</h3>
      ${list(s.bullets)}
      ${s.noteBullets.length ? `<p class="rs-from">From my notes</p>${list(s.noteBullets, 'rs-notes')}` : ''}
    </section>`).join('');
  const also = sheet.also.length
    ? `<section class="rs-section" data-section="also"><h3>${++n}. Also noticed</h3>${list(sheet.also, 'rs-notes')}</section>` : '';
  const questions = `<section class="rs-section" data-section="questions"><h3>${++n}. My questions</h3>${
    sheet.questions.length ? list(sheet.questions) : '<p class="rs-empty">None added</p>'}</section>`;
  return `
    <article class="report-sheet doctor-sheet">
      <header class="rs-head"><h2>${esc(sheet.title)}</h2><p>${esc(sheet.period)}</p></header>
      ${sections}${also}${questions}
    </article>`;
}

// ---------- my analysis ----------------------------------------------------

function strip(m, analysis) {
  const byDay = Object.fromEntries(m.perDay.map((d) => [d.day, d]));
  const cells = analysis.period.dayList.map((day) => {
    const d = byDay[day];
    const off = analysis.excludedDays.includes(day);
    const cls = off ? 'off' : d ? d.cls : 'none';
    const tip = `${shortDay(day)}: ${off ? 'medication not taken (left out)' : d ? d.values.join(', ') : 'not logged'}`;
    return `<span class="cell ${cls}" title="${esc(tip)}"></span>`;
  }).join('');
  return `<div class="strip" role="img" aria-label="${esc(m.label)} by day">${cells}</div>`;
}

function measureRow(m, analysis, include) {
  const check = m.check ? `
      <label class="rs-include"><input type="checkbox" data-action="report-include" data-id="${m.id}"${include.includes(m.id) ? ' checked' : ''}>
      Include on doctor sheet</label>` : '';
  return `
    <div class="rs-measure trend-${m.trend}" data-measure="${m.id}">
      <div class="rs-mhead"><span class="rs-mlabel">${esc(m.label)}</span><span class="rs-trend">${esc(TREND_LABELS[m.trend])}</span></div>
      ${strip(m, analysis)}
      <p class="rs-counts">${m.n ? `${m.goodDays} good · ${m.concernDays} concern · ${m.n} days` : 'No answers yet'}</p>
      ${check}
    </div>`;
}

function timeOfDay(analysis) {
  const rows = analysis.measures.filter((m) => m.bands && m.bands.some((b) => b.count));
  if (!rows.length) return '';
  const bands = rows[0].bands.map((b) => `<th>${esc(b.label)}</th>`).join('');
  const body = rows.map((m) => `<tr><td>${esc(m.label)}</td>${m.bands.map((b) => `<td>${
    b.count ? `${b.good} good<br>${b.concern} concern<br><span class="rs-of">of ${b.count}</span>` : '–'}</td>`).join('')}</tr>`).join('');
  return `<section class="rs-section"><h3>Time of day</h3>
    <div class="rs-scroll"><table class="rs-table"><thead><tr><th></th>${bands}</tr></thead><tbody>${body}</tbody></table></div></section>`;
}

export function renderAnalysis(analysis, include = []) {
  const p = analysis.period;
  const med = analysis.medication;
  const missing = analysis.completeness.filter((c) => !c.answers && !c.notes).map((c) => shortDay(c.day));
  const checks = analysis.measures.filter((m) => m.check);
  const sections = REPORT_SECTIONS.map((s) => `
    <section class="rs-section"><h3>${esc(s.title)}</h3>
      ${analysis.measures.filter((m) => m.section === s.id).map((m) => measureRow(m, analysis, include)).join('')}
    </section>`).join('');
  const symptoms = analysis.symptoms.length
    ? list(analysis.symptoms.map((x) => `${x.label}: ${x.days} day${x.days === 1 ? '' : 's'}`)) : '<p class="rs-empty">None logged</p>';
  const notes = analysis.notes.length
    ? `<ul class="rs-notes">${analysis.notes.map((n) => `<li><span class="rs-date">${esc(shortDay(n.day))} ${esc(String(n.time).slice(11, 16))}</span> ${esc(n.text)}</li>`).join('')}</ul>`
    : '<p class="rs-empty">No notes</p>';

  return `
    <article class="report-sheet analysis-sheet">
      <header class="rs-head"><h2>My analysis</h2><p>${esc(shortDay(p.from))} – ${esc(shortDay(p.to))}</p></header>
      <section class="rs-section"><h3>Data</h3><ul>
        <li>${p.loggedDays} of ${p.dayList.length} days logged${missing.length ? ` (nothing on ${esc(missing.join(', '))})` : ''}</li>
        <li>Medication logged as taken on ${med.takenDays} day${med.takenDays === 1 ? '' : 's'}${med.usualHour !== null ? `, usually around ${hourLabel(med.usualHour)}` : ''}</li>
        ${med.notTakenDays.length ? `<li>Not taken: ${esc(med.notTakenDays.map(shortDay).join(', '))} (left out of the trends)</li>` : ''}
      </ul>
      <p class="rs-legend"><span class="cell good"></span> good <span class="cell neutral"></span> neutral <span class="cell concern"></span> concern <span class="cell none"></span> not logged</p>
      </section>
      ${checks.length ? `<section class="rs-section rs-check"><h3>Check before leaving out</h3>
        <p>Fewer than 4 days logged, but something stood out. Tick to put it on the doctor sheet.</p>
        ${checks.map((m) => measureRow(m, analysis, include)).join('')}</section>` : ''}
      ${sections}
      ${timeOfDay(analysis)}
      <section class="rs-section"><h3>Symptoms</h3>${symptoms}</section>
      <section class="rs-section"><h3>All notes</h3>${notes}</section>
    </article>`;
}

// ---------- files for Drive ------------------------------------------------

const FILE_CSS = `
body{font:15px/1.45 -apple-system,"Segoe UI",Roboto,sans-serif;color:#2B2B2B;max-width:720px;margin:24px auto;padding:0 16px}
h2{margin:0}h3{font-size:16px;margin:18px 0 6px}.rs-head p{color:#7A7873;margin:4px 0 0}
ul{margin:4px 0;padding-left:20px}li{margin:3px 0}.rs-from{font-size:13px;color:#7A7873;margin:6px 0 0}
.rs-notes li{font-style:italic}.strip{display:flex;gap:2px}.cell{display:inline-block;width:14px;height:14px;border-radius:3px;background:#EEE}
.cell.good{background:#9DBFAE}.cell.neutral{background:#D9D6CF}.cell.concern{background:#D9A877}.cell.off{background:repeating-linear-gradient(45deg,#EEE,#EEE 3px,#CCC 3px,#CCC 5px)}
.rs-mhead{display:flex;justify-content:space-between}.rs-trend,.rs-counts,.rs-of,.rs-date{color:#7A7873;font-size:13px}
.rs-measure{margin:8px 0}.rs-include{display:none}table{border-collapse:collapse}td,th{padding:4px 8px;border-bottom:1px solid #E4E2DD;text-align:left;font-size:13px}`;

export function standaloneHtml(title, bodyHtml) {
  return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<title>${esc(title)}</title><style>${FILE_CSS}</style></head><body>${bodyHtml}</body></html>\n`;
}
