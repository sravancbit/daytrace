/* =========================================================================
   timeline-view.js — draws a day's check-ins as cards, and the
   "Not captured yet" list. HTML only; taps are handled by the screen
   using data-action:
     toggle-card     expand / collapse a card       (data-entry)
     edit-entry      "Update answers" on a card      (data-entry)
     answer-missing  tap a not-captured question     (data-key)
   Collapsed cards show concerns (adverse answers) first.
   ========================================================================= */

import { esc } from './question-view.js';

function line(l) {
  return `<li class="tl-line ${l.adverse ? 'adverse' : ''}">
    ${l.adverse ? '<span class="flag" aria-label="Concern">⚠</span>' : ''}
    <span class="tl-label">${esc(l.label)}:</span> ${esc(l.text)}</li>`;
}

/** cards from day-view.js buildTimeline(); expanded = Set of entry ids */
export function renderTimeline(cards, expanded) {
  if (!cards.length) return '<p class="hint">No check-ins on this day yet.</p>';
  return `<div class="timeline">${cards.map((c) => {
    const open = expanded.has(c.entry.id);
    const others = c.lines.length - c.adverse.length;
    let body;
    if (open) body = `<ul class="tl-lines">${c.lines.map(line).join('')}</ul>`;
    else if (c.adverse.length) {
      body = `<ul class="tl-lines">${c.adverse.map(line).join('')}</ul>
        ${others ? `<p class="tl-more">+ ${others} other answer${others === 1 ? '' : 's'}</p>` : ''}`;
    } else {
      body = `<p class="tl-ok">✓ No concerns · ${c.lines.length} answer${c.lines.length === 1 ? '' : 's'}</p>`;
    }
    return `
      <article class="card" data-entry="${esc(c.entry.id)}">
        <div class="card-head">
          <span class="card-time">${esc(c.clock)}</span>
          <span class="card-title">Check-in${c.entry.time_overridden ? ' · time set manually' : ''}</span>
          <button type="button" class="link-btn small" data-action="toggle-card" data-entry="${esc(c.entry.id)}"
            aria-expanded="${open}">${open ? 'Show less' : 'Show all'}</button>
        </div>
        ${body}
        <button type="button" class="skip-btn card-edit" data-action="edit-entry" data-entry="${esc(c.entry.id)}">Update answers</button>
      </article>`;
  }).join('')}</div>`;
}

/** items from day-view.js notCaptured() */
export function renderNotCaptured(items) {
  if (!items.length) return '<p class="tl-ok">✓ Everything captured for this day.</p>';
  const note = (s) => (s === 'skipped' ? ' · skipped' : s === 'skipped_day' ? ' · not today' : '');
  return `
    <section class="not-captured">
      <h2 class="q-title">Not captured yet</h2>
      <div class="chips">${items.map(({ unit, status }) =>
        `<button type="button" class="chip" data-action="answer-missing" data-key="${esc(unit.key)}">${esc(unit.label)}${note(status)}</button>`).join('')}
      </div>
    </section>`;
}
