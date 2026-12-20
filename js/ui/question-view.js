/* =========================================================================
   question-view.js — draws ONE question as HTML (title, answer tiles,
   Skip / Not today buttons).

   It only produces HTML. Taps are handled in log-screen.js using the
   data-action / data-key / data-value attributes set here.
   ========================================================================= */

import { hourLabel } from '../logic/time.js';

/** Make text safe to put inside HTML */
export function esc(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Option ids can be numbers or text; keep the exact type through the HTML
export const encodeValue = (v) => encodeURIComponent(JSON.stringify(v));
export const decodeValue = (s) => JSON.parse(decodeURIComponent(s));

function isSelected(current, optionId) {
  if (Array.isArray(current)) return current.includes(optionId);
  return current === optionId;
}

function chip(unit, optionId, label, current, extraClass = '') {
  const sel = isSelected(current, optionId);
  return `<button type="button" class="chip ${extraClass} ${sel ? 'selected' : ''}" aria-pressed="${sel}"
    data-action="answer" data-key="${esc(unit.key)}" data-value="${encodeValue(optionId)}">${esc(label)}</button>`;
}

/**
 * HTML for one question.
 * opts:
 *   value      current answer value (undefined if none)
 *   status     'skipped' | 'skipped_day' | undefined
 *   expanded   show the extra hour tiles
 *   followUp   true for inline follow-ups (smaller, indented)
 *   showSkip   show Skip / Not today buttons
 *   multiDone  multi-select already confirmed with Done
 */
export function renderQuestion(unit, opts = {}) {
  const { value, status, expanded = false, followUp = false, showSkip = true, multiDone = false } = opts;
  let body = '';

  if (unit.type === 'hour') {
    const tiles = (hours) => hours.map((h) => chip(unit, h, hourLabel(h), value, 'tile')).join('');
    body += `<div class="tiles">${tiles(unit.hours.main)}</div>`;
    if (expanded) body += `<div class="tiles other-hours">${tiles(unit.hours.other)}</div>`;
    body += `<div class="chips">
      <button type="button" class="chip quiet" data-action="toggle-hours" data-key="${esc(unit.key)}">
        ${expanded ? 'Hide other hours' : 'Show other hours'}</button>
      ${unit.options.map((o) => chip(unit, o.id, o.label, value)).join('')}
    </div>`;
  } else if (unit.type === 'single' && unit.options.length <= 3) {
    // Short scales (e.g. Less / Usual / More) as one even row of tiles
    body += `<div class="tiles tiles-3">${unit.options.map((o) => chip(unit, o.id, o.label, value, 'tile')).join('')}</div>`;
  } else {
    body += `<div class="chips">${unit.options.map((o) => chip(unit, o.id, o.label, value)).join('')}`;
    if (unit.type === 'multi') {
      body += `<button type="button" class="chip done-chip ${multiDone ? 'selected' : ''}"
        data-action="multi-done" data-key="${esc(unit.key)}">Done</button>`;
    }
    body += '</div>';
  }

  let note = '';
  if (status === 'skipped') note = '<span class="q-note">Skipped</span>';
  if (status === 'skipped_day') note = '<span class="q-note">Not today</span>';

  const skipButtons = showSkip ? `
    <div class="q-skip">
      <button type="button" class="link-btn small" data-action="skip" data-key="${esc(unit.key)}">Skip</button>
      <button type="button" class="link-btn small" data-action="skip-day" data-key="${esc(unit.key)}">Not today</button>
    </div>` : '';

  return `
    <section class="q ${followUp ? 'followup' : ''}" data-key="${esc(unit.key)}">
      <div class="q-head">
        <h2 class="q-title">${esc(unit.prompt)} ${note}</h2>
        ${skipButtons}
      </div>
      ${body}
    </section>`;
}
