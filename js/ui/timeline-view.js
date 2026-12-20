/* =========================================================================
   timeline-view.js — draws a day: the "Daily" tile (once-a-day questions),
   one card per time the repeatable questions were answered, and the
   "Not captured yet" list. HTML only; taps are handled by the screen:
     toggle-card     expand / collapse (data-entry; "daily" for the tile)
     edit-daily      Edit on the Daily tile
     edit-entry      Edit on a repeatable card       (data-entry)
     answer-again    Answer again (new repeatable answers)
     answer-missing  tap a not-captured question     (data-key)
     edit-note       Edit on a note card             (data-note)
     play-note       ▶ Play on a note card           (data-audio)
   Collapsed tiles/cards show concerns (adverse answers) first.
   ========================================================================= */

import { esc } from './question-view.js';
import { renderPlayButton } from './note-view.js';

function line(l) {
  return `<li class="tl-line ${l.adverse ? 'adverse' : ''}">
    ${l.adverse ? '<span class="flag" aria-label="Concern">⚠</span>' : ''}
    <span class="tl-label">${esc(l.label)}:</span> ${esc(l.text)}</li>`;
}

/** Lines: all when open; otherwise concerns + "N other answers" (or "No concerns") */
function body(lines, adverse, open) {
  if (!lines.length) return '<p class="tl-more">Nothing recorded yet.</p>';
  const others = lines.length - adverse.length;
  const plural = (n) => `${n} answer${n === 1 ? '' : 's'}`;
  if (open) return `<ul class="tl-lines">${lines.map(line).join('')}</ul>`;
  if (adverse.length) {
    return `<ul class="tl-lines">${adverse.map(line).join('')}</ul>
      ${others ? `<p class="tl-more">+ ${others} other ${others === 1 ? 'answer' : 'answers'}</p>` : ''}`;
  }
  return `<p class="tl-ok">✓ No concerns · ${plural(lines.length)}</p>`;
}

function toggle(id, open, hasLines) {
  return hasLines ? `<button type="button" class="link-btn small" data-action="toggle-card" data-entry="${esc(id)}"
    aria-expanded="${open}">${open ? 'Show less' : 'Show all'}</button>` : '';
}

/** tile from day-view.js dailyTile(); expanded = Set ("daily" = tile open) */
export function renderDailyTile(tile, expanded) {
  const open = expanded.has('daily');
  return `
    <article class="card daily-tile">
      <div class="card-head">
        <span class="card-time">Daily</span>
        <span class="card-title">once a day</span>
        ${toggle('daily', open, tile.lines.length)}
      </div>
      ${body(tile.lines, tile.adverse, open)}
      <button type="button" class="skip-btn card-edit" data-action="edit-daily">Edit</button>
    </article>`;
}

const NOTE_PREVIEW_CHARS = 140;

/** A voice / typed note card: time, text (shortened when collapsed), Edit, ▶ Play */
function renderNoteCard(c, expanded, playing) {
  const n = c.note;
  const open = expanded.has(n.id);
  const long = n.text.length > NOTE_PREVIEW_CHARS;
  const text = !n.text ? '<p class="tl-more">No text yet.</p>'
    : `<p class="note-body">${esc(open || !long ? n.text : n.text.slice(0, NOTE_PREVIEW_CHARS).trimEnd() + '…')}</p>`;
  return `
    <article class="card note-card" data-note="${esc(n.id)}">
      <div class="card-head">
        <span class="card-time">${esc(c.clock)}</span>
        <span class="card-title">${n.audio_id || n.audio_deleted ? 'Voice note' : 'Note'}</span>
        ${toggle(n.id, open, long)}
      </div>
      ${text}
      <div class="card-actions">
        <button type="button" class="skip-btn card-edit" data-action="edit-note" data-note="${esc(n.id)}">Edit</button>
        ${renderPlayButton(n.audio_id, playing === n.audio_id)}
      </div>
    </article>`;
}

/**
 * items from day-view.js throughTheDay() (answer cards + note cards);
 * expanded = Set of entry / note ids; playing = audio id now playing
 */
export function renderRepeatableCards(cards, expanded, playing = null) {
  const list = cards.map((c) => {
    if (c.kind === 'note') return renderNoteCard(c, expanded, playing);
    const open = expanded.has(c.entry.id);
    return `
      <article class="card" data-entry="${esc(c.entry.id)}">
        <div class="card-head">
          <span class="card-time">${esc(c.clock)}</span>
          <span class="card-title">${c.entry.time_overridden ? 'time set manually' : ''}</span>
          ${toggle(c.entry.id, open, true)}
        </div>
        ${body(c.lines, c.adverse, open)}
        <button type="button" class="skip-btn card-edit" data-action="edit-entry" data-entry="${esc(c.entry.id)}">Edit</button>
      </article>`;
  }).join('');
  return `
    <div class="section-head">
      <h2 class="section-title">Through the day</h2>
      <button type="button" class="btn primary small-primary" data-action="answer-again">Answer again</button>
    </div>
    ${cards.length ? `<div class="timeline">${list}</div>` : '<p class="hint">No answers yet for focus, mood, tasks, physical or appetite.</p>'}`;
}

/** items from day-view.js notCaptured() */
export function renderNotCaptured(items) {
  if (!items.length) return '<p class="tl-ok">✓ Everything captured for this day.</p>';
  const note = (s) => (s === 'skipped' ? ' · skipped' : s === 'skipped_day' ? ' · not today' : '');
  return `
    <section class="not-captured">
      <h2 class="section-title">Not captured yet</h2>
      <div class="chips">${items.map(({ unit, status }) =>
        `<button type="button" class="chip" data-action="answer-missing" data-key="${esc(unit.key)}">${esc(unit.label)}${note(status)}</button>`).join('')}
      </div>
    </section>`;
}

/**
 * The whole day: Daily tile, "Through the day" (answer + note cards),
 * not captured (missing = null hides it). playing = audio id now playing.
 */
export function renderDay({ tile, cards, missing }, expanded, playing = null) {
  return `
    <div class="timeline">${renderDailyTile(tile, expanded)}</div>
    ${renderRepeatableCards(cards, expanded, playing)}
    ${missing ? renderNotCaptured(missing) : ''}`;
}
