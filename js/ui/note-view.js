/* =========================================================================
   note-view.js — draws the voice-note screens (HTML only):
     renderRecording   while recording: timer, live dictated text, Stop
     renderNoteEditor  the note's text (auto-saved), ▶ Play, Delete, Done
   Taps (handled by the screen):
     voice-stop  voice-type
     note-done  note-delete  note-delete-confirm  note-delete-cancel
     play-note (data-audio)
   Typing in the text box fires an "input" event on [data-note-text].
   Also: makeAutosave(), used by screens to save text shortly after typing.
   ========================================================================= */

import { esc } from './question-view.js';

/** 75 → "1:15" */
export function clockSecs(secs) {
  const s = Math.max(0, Math.floor(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function renderRecording({ text = '', secs = 0, maxSeconds = 180 }) {
  return `
    <section class="voice" aria-live="polite">
      <p class="voice-state"><span class="rec-dot" aria-hidden="true"></span> Recording
        <span class="voice-timer">${clockSecs(secs)} / ${clockSecs(maxSeconds)}</span></p>
      <p class="voice-live">${text ? esc(text) : '<span class="hint">Speak now… your words appear here.</span>'}</p>
      <button type="button" class="btn primary voice-stop" data-action="voice-stop">■ Stop</button>
      <button type="button" class="link-btn" data-action="voice-type">Type instead</button>
    </section>`;
}

export function renderPlayButton(audioId, playing) {
  if (!audioId) return '';
  return `<button type="button" class="skip-btn" data-action="play-note" data-audio="${esc(audioId)}"
    aria-pressed="${playing}">${playing ? '■ Stop' : '▶ Play'}</button>`;
}

/**
 * note: the saved note. opts: { playing, confirmDelete, message, title }
 */
export function renderNoteEditor(note, { playing = false, confirmDelete = false, message = '', title = 'Note' } = {}) {
  if (confirmDelete) {
    return `
      <header class="screen-header"><h1>Delete this note?</h1></header>
      <p>The note's text${note.audio_id ? ' and its recording are' : ' is'} removed.</p>
      <div class="actions">
        <button type="button" class="btn danger" data-action="note-delete-confirm">Delete</button>
        <button type="button" class="btn" data-action="note-delete-cancel">Cancel</button>
      </div>`;
  }
  const recInfo = note.audio_id ? `Recording ${clockSecs(note.duration_s)}`
    : note.audio_deleted ? 'Recording deleted from this device' : '';
  return `
    <header class="screen-header">
      <div><h1>${esc(title)}</h1><span class="sub">${esc(note.time.slice(11, 16))}${recInfo ? ' · ' + esc(recInfo) : ''}</span></div>
      <button type="button" class="link-btn" data-action="note-done">Done</button>
    </header>
    ${message ? `<p class="notice">${esc(message)}</p>` : ''}
    <label class="visually-hidden" for="note-text">Note text</label>
    <textarea id="note-text" class="note-text" data-note-text rows="6"
      placeholder="Type your note (or use the keyboard's mic)">${esc(note.text)}</textarea>
    <p class="hint">Saved automatically.</p>
    <div class="note-tools">
      ${renderPlayButton(note.audio_id, playing)}
      <button type="button" class="link-btn note-delete" data-action="note-delete">Delete note</button>
    </div>
    <div class="actions"><button type="button" class="btn primary" data-action="note-done">Done</button></div>`;
}

/**
 * Saves text shortly after typing stops. save(text) returns a Promise.
 * flush() saves any pending text immediately.
 */
export function makeAutosave(save, delayMs = 500) {
  let timer = null;
  let pending = null;
  let last = Promise.resolve();
  const run = () => {
    timer = null;
    if (pending === null) return last;
    const text = pending;
    pending = null;
    last = last.then(() => save(text));
    return last;
  };
  return {
    queue(text) { pending = text; clearTimeout(timer); timer = setTimeout(run, delayMs); },
    flush() { clearTimeout(timer); return run(); },
  };
}
