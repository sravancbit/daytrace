/* =========================================================================
   time-picker.js — panel for changing a check-in's date and time
   (back-dating or future-dating). All tiles, no dropdowns:
   Day → Hour → Minutes (:00 :15 :30 :45).

   Produces HTML only; taps are handled in log-screen.js (data-action="tp-…").
   ========================================================================= */

import { addDays, hourLabel, shortDate } from '../logic/time.js';
import { esc } from './question-view.js';

const MINUTES = [0, 15, 30, 45];

/** sel = { day: "2026-12-20", hour: 9, minute: 15 } */
export function renderTimePicker(sel, todayKey) {
  const dayChoices = [
    ['Yesterday', addDays(todayKey, -1)],
    ['Today', todayKey],
    ['Tomorrow', addDays(todayKey, 1)],
  ];
  const isOther = !dayChoices.some(([, k]) => k === sel.day);

  const tile = (action, value, label, on) =>
    `<button type="button" class="chip tile ${on ? 'selected' : ''}" aria-pressed="${on}"
      data-action="${action}" data-value="${esc(value)}">${esc(label)}</button>`;

  const hours = [];
  for (let h = 0; h < 24; h++) hours.push(tile('tp-hour', h, hourLabel(h), sel.hour === h));

  return `
    <section class="q">
      <h2 class="q-title">Day</h2>
      <div class="chips">
        ${dayChoices.map(([label, k]) => tile('tp-day', k, label, sel.day === k)).join('')}
        <label class="chip date-chip ${isOther ? 'selected' : ''}">
          ${isOther ? esc(shortDate(sel.day)) : 'Other date…'}
          <input type="date" data-action="tp-date" value="${esc(sel.day)}">
        </label>
      </div>
    </section>
    <section class="q">
      <h2 class="q-title">Hour</h2>
      <div class="tiles">${hours.join('')}</div>
    </section>
    <section class="q">
      <h2 class="q-title">Minutes</h2>
      <div class="tiles">${MINUTES.map((m) => tile('tp-min', m, ':' + String(m).padStart(2, '0'), sel.minute === m)).join('')}</div>
    </section>
    <div class="actions">
      <button type="button" class="btn primary" data-action="tp-apply">Set time</button>
      <button type="button" class="btn" data-action="tp-now">Use current time</button>
      <button type="button" class="link-btn" data-action="tp-cancel">Cancel</button>
    </div>`;
}
