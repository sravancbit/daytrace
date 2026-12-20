/* =========================================================================
   step3b-voice.tests.js — voice / typed notes, recordings, settings.

   The microphone and dictation are replaced by a stand-in
   (window.DAYTRACE_FAKE_VOICE in the app frame, see voice-recorder.js):
   it "dictates" the given text word by word and returns a tiny fake
   recording. Real recording/dictation is checked on the phone
   (check.html voice test), not here.
   ========================================================================= */

import {
  assert, assertEq, sleep, appErrors, frame, $, $$, loadApp, resetAppDb, waitFor, tap, act, settle,
  view, readStore, liveAnswers, clickTab, APP_DB,
} from './helpers.js';
import * as db from '../js/storage/db.js';
import * as repo from '../js/storage/repository.js';
import { setClock } from '../js/logic/time.js';
import { getUnit } from '../js/logic/questions.js';
import { throughTheDay } from '../js/logic/day-view.js';

const SAID = 'Felt calm after lunch but focus dropped at three';

// ---------- helpers --------------------------------------------------------

/** Use the repository directly on the app's test database at a fixed time */
async function withRepo(at, fn) {
  db.configureDb(APP_DB);
  setClock(() => new Date(at));
  try { return await fn(); } finally { await db.close(); }
}
const at = (iso) => setClock(() => new Date(iso));

function fakeVoice(settings = {}) {
  frame.contentWindow.DAYTRACE_FAKE_VOICE = { text: SAID, ...settings };
}
const liveNotes = async () => (await readStore('notes')).filter((n) => !n.deleted);
const noteText = () => $('[data-note-text]');

/** Type into the note box like a person (fires the input event) */
async function typeNote(text, wait = 800) {
  const box = noteText();
  box.value = text;
  box.dispatchEvent(new frame.contentWindow.Event('input', { bubbles: true }));
  await sleep(wait); // auto-save waits 500 ms after typing stops
}

/** 🎤, let the fake dictate for a moment, then ■ Stop */
async function recordNote(ms = 600) {
  await act('voice-start', null, 150);
  assertEq(view(), 'voice', 'recording view');
  await sleep(ms);
  await act('voice-stop', null, 300);
  await waitFor(() => view() === 'note', 'note editor after Stop');
}

async function finishRound() {
  while (view() === 'round') { await act('next'); await settle(); }
}

export const STEP3B_TESTS = [
  // ---------------- logic ----------------
  {
    name: 'Notes appear among the "Through the day" cards in time order',
    run: async () => {
      const entries = [{ id: 'e1', time: '2026-12-20T08:00:00+08:00' }, { id: 'e2', time: '2026-12-20T15:00:00+08:00' }];
      const answers = [{ category: 'focus', item: null, value: 'locked_in', status: 'answered', entry_id: 'e1', created_ms: 1 },
        { category: 'mood', item: null, value: 'good', status: 'answered', entry_id: 'e2', created_ms: 2 }];
      const notes = [{ id: 'n1', time: '2026-12-20T09:30:00+08:00', text: 'a' }, { id: 'n2', time: '2026-12-20T07:00:00+08:00', text: 'b' }];
      assertEq(throughTheDay(entries, answers, notes).map((c) => `${c.kind} ${c.clock}`),
        ['note 07:00', 'answers 08:00', 'note 09:30', 'answers 15:00'], 'order');
    },
  },
  // ---------------- data ----------------
  {
    name: 'A note within 5 minutes of answers joins that check-in; later it starts a new one',
    run: async () => {
      await resetAppDb();
      await withRepo('2026-12-20T08:00', async () => {
        const a = await repo.recordAnswer(getUnit('focus'), 'locked_in');
        at('2026-12-20T08:04');
        const n1 = await repo.saveNote({ text: 'one', source: 'dictation' });
        assertEq(n1.entry_id, a.entry_id, 'joined the check-in');
        assertEq(n1.time.slice(11, 16), '08:04', 'note keeps its own time');
        at('2026-12-20T08:20');
        const n2 = await repo.saveNote({ text: 'two', source: 'dictation' });
        assert(n2.entry_id !== a.entry_id, 'new check-in after 5 minutes');
      });
    },
  },
  {
    name: 'Recording kept separately; dictated text kept unchanged next to the editable text',
    run: async () => {
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        const blob = new Blob(['abc123'], { type: 'audio/mp4' });
        const n = await repo.saveNote({ text: SAID, source: 'dictation', audio: { blob, mime: 'audio/mp4', durationSec: 12.4 } });
        assertEq([n.text_source, n.transcript_original, n.language, n.duration_s, n.audio_size], ['dictation', SAID, 'en-IN', 12, 6], 'note fields');
        const rec = await repo.getAudio(n.audio_id);
        assertEq([rec.note_id, rec.mime, await rec.blob.text()], [n.id, 'audio/mp4', 'abc123'], 'recording');
        await repo.updateNoteText(n.id, 'Felt calm after lunch');
        let saved = await repo.getNote(n.id);
        assertEq([saved.text, saved.transcript_original, saved.text_source], ['Felt calm after lunch', SAID, 'dictation_edited'], 'after edit');
        await repo.updateNoteText(n.id, SAID);
        saved = await repo.getNote(n.id);
        assertEq(saved.text_source, 'dictation', 'back to the dictated text');
      });
    },
  },
  {
    name: 'Deleting a note removes its recording; an empty check-in goes too, one with answers stays',
    run: async () => {
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        const blob = new Blob(['x'], { type: 'audio/mp4' });
        const lone = await repo.saveNote({ text: 'alone', source: 'dictation', audio: { blob, durationSec: 1 } });
        await repo.deleteNote(lone.id);
        assert(!(await repo.getAudio(lone.audio_id)), 'recording removed');
        assert((await repo.getEntry(lone.entry_id)).deleted, 'empty check-in removed');
        await repo.endActiveEntry();
        const a = await repo.recordAnswer(getUnit('mood'), 'good');
        const n = await repo.saveNote({ text: 'with answers', source: 'typed' });
        await repo.deleteNote(n.id);
        assert(!(await repo.getEntry(a.entry_id)).deleted, 'check-in with answers kept');
      });
    },
  },
  {
    name: 'Deleting a card\'s answers keeps the check-in while a note still belongs to it',
    run: async () => {
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        const a = await repo.recordAnswer(getUnit('mood'), 'good');
        await repo.saveNote({ text: 'note', source: 'typed' });
        await repo.removeAnswers([a.id]);
        assert(!(await repo.getEntry(a.entry_id)).deleted, 'check-in kept for the note');
        assertEq((await repo.getDay('2026-12-20')).notes.map((n) => n.text), ['note'], 'note still there');
      });
    },
  },
  {
    name: 'Delete old recordings: only older ones go, the notes\' text stays; 0 = all',
    run: async () => {
      await resetAppDb();
      await withRepo('2026-11-01T09:00', async () => {
        const mk = (t) => repo.saveNote({ text: t, source: 'dictation', audio: { blob: new Blob([t]), durationSec: 2 } });
        const old = await mk('old');
        at('2026-12-15T09:00');
        const recent = await mk('recent');
        at('2026-12-20T10:00');
        assertEq(await repo.recordingStats(30), { count: 1, bytes: 3 }, 'older than 30 days');
        assertEq(await repo.deleteRecordingsOlderThan(30), { count: 1, bytes: 3 }, 'removed');
        const o = await repo.getNote(old.id);
        assertEq([o.text, o.audio_id, o.audio_deleted], ['old', null, true], 'old note keeps text');
        assert(await repo.getAudio(recent.audio_id), 'recent recording kept');
        await repo.deleteRecordingsOlderThan(0);
        assertEq(await repo.recordingStats(0), { count: 0, bytes: 0 }, 'all removed');
        assertEq((await repo.getNote(recent.id)).text, 'recent', 'text kept');
      });
    },
  },
  {
    name: 'A day with only a note gets a dot in the Calendar',
    run: async () => {
      await resetAppDb();
      await withRepo('2026-12-18T21:00', async () => {
        await repo.saveNote({ text: 'just a note', source: 'typed' });
        assert((await repo.getDaysWithEntries()).has('2026-12-18'), 'day listed');
      });
    },
  },
  {
    name: 'Upgrading an existing (version 1) database keeps all answers and adds notes',
    run: async () => {
      await resetAppDb();
      await new Promise((resolve, reject) => {
        const r = indexedDB.open(APP_DB, 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          d.createObjectStore('entries', { keyPath: 'id' }).createIndex('day', 'day');
          d.createObjectStore('answers', { keyPath: 'id' }).createIndex('day', 'day');
          d.createObjectStore('meta', { keyPath: 'key' });
          r.transaction.objectStore('answers').put({ id: 'a-old', day: '2026-12-01', category: 'mood', item: null, value: 'good', status: 'answered', deleted: false });
        };
        r.onsuccess = () => { r.result.close(); resolve(); };
        r.onerror = () => reject(r.error);
      });
      await withRepo('2026-12-20T10:00', async () => {
        const day = await repo.getDay('2026-12-01');
        assertEq([day.answers.map((a) => a.id), day.notes], [['a-old'], []], 'old answer kept, notes empty');
      });
    },
  },
  // ---------------- screen ----------------
  {
    name: '🎤 is in the top bar on question screens and on "All done"',
    run: async () => {
      await loadApp('', { now: '2026-12-20T10:00' });
      assert($('.screen-header [data-action="voice-start"]'), 'mic on question screen');
      await finishRound();
      assertEq(view(), 'done', 'done view');
      assert($('.screen-header [data-action="voice-start"]'), 'mic on All done');
    },
  },
  {
    name: 'Record: live words and timer while recording; Stop saves the note with its recording',
    run: async () => {
      await loadApp('', { now: '2026-12-20T10:00' });
      fakeVoice();
      await act('voice-start', null, 150);
      assertEq(view(), 'voice', 'recording view');
      assert(!$('[data-action="voice-start"]'), 'no 🎤 while recording');
      await sleep(500);
      assert($('.voice-live').textContent.includes('Felt calm'), `live text: ${$('.voice-live').textContent}`);
      assert(/0:0\d \/ 3:00/.test($('.voice-timer').textContent), `timer: ${$('.voice-timer').textContent}`);
      await act('voice-stop', null, 300);
      await waitFor(() => view() === 'note', 'note editor');
      assertEq(noteText().value, SAID, 'text in the box');
      const [n] = await liveNotes();
      assertEq([n.text, n.text_source, !!n.audio_id], [SAID, 'dictation', true], 'saved note');
      assertEq((await readStore('audio')).length, 1, 'one recording');
    },
  },
  {
    name: 'Editing the text auto-saves (no Save button); Done returns to the same question screen',
    run: async () => {
      await loadApp('', { now: '2026-12-20T10:00' });
      fakeVoice();
      await tap('medication', 7);
      const pageBefore = $('.pager-count').textContent;
      await recordNote();
      assert(!$$('button').some((b) => /^save$/i.test(b.textContent.trim())), 'no Save button');
      await typeNote('Felt calm after lunch.');
      const [n] = await liveNotes();
      assertEq([n.text, n.text_source, n.transcript_original], ['Felt calm after lunch.', 'dictation_edited', SAID], 'auto-saved');
      await act('note-done', null, 200);
      assertEq([view(), $('.pager-count').textContent], ['round', pageBefore], 'back where I was');
    },
  },
  {
    name: 'A note made right after answering joins that check-in but shows as its own card',
    run: async () => {
      await loadApp('', { now: '2026-12-20T10:00' });
      fakeVoice();
      await tap('medication', 7);
      await tap('sleep', 4);
      await finishRound();
      await recordNote();
      await act('note-done', null, 200);
      assertEq(view(), 'done', 'done view');
      const [n] = await liveNotes();
      const med = (await liveAnswers()).find((a) => a.category === 'medication');
      assertEq(n.entry_id, med.entry_id, 'same check-in');
      const note = $('.log-screen .note-card');
      assert(note && note.textContent.includes('Felt calm'), 'note card on All done');
      assert(note.querySelector('[data-action="edit-note"]') && note.querySelector('[data-action="play-note"]'), 'Edit + ▶ Play');
      assert(textNoSpace(note).includes('Voice note'), 'labelled Voice note');
    },
  },
  {
    name: 'Type instead: typed note saved; Done on an empty note removes it',
    run: async () => {
      await loadApp('', { now: '2026-12-20T10:00' });
      fakeVoice();
      await act('voice-start', null, 200);
      await act('voice-type', null, 300);
      await waitFor(() => view() === 'note', 'editor');
      assertEq(noteText().value, '', 'empty box');
      assertEq((await readStore('audio')).length, 0, 'recording dropped');
      await typeNote('Typed by hand');
      let notes = await liveNotes();
      assertEq(notes.map((n) => [n.text, n.text_source]), [['Typed by hand', 'typed']], 'typed note');
      await act('note-done', null, 200);
      // An empty one is not kept
      await act('voice-start', null, 200);
      await act('voice-type', null, 300);
      await act('note-done', null, 300);
      notes = await liveNotes();
      assertEq(notes.length, 1, 'empty note removed');
    },
  },
  {
    name: 'No microphone permission: says so and opens a typed note instead',
    run: async () => {
      await loadApp('', { now: '2026-12-20T10:00' });
      fakeVoice({ fail: 'Permission denied' });
      await act('voice-start', null, 300);
      await waitFor(() => view() === 'note', 'typed note editor');
      assert($('.notice') && $('.notice').textContent.includes('type the note instead'), $('.notice')?.textContent);
    },
  },
  {
    name: 'Recording stops by itself at the time limit and is saved',
    run: async () => {
      await loadApp('', { now: '2026-12-20T10:00' });
      fakeVoice({ maxSeconds: 1 });
      await act('voice-start', null, 100);
      await waitFor(() => view() === 'note', 'note editor after the limit', 4000);
      assertEq((await liveNotes()).length, 1, 'saved');
    },
  },
  {
    name: 'Leaving the Log tab while recording saves what was said',
    run: async () => {
      await loadApp('', { now: '2026-12-20T10:00' });
      fakeVoice();
      await act('voice-start', null, 150);
      await sleep(400);
      await clickTab('calendar');
      await sleep(500);
      const notes = await liveNotes();
      assertEq(notes.length, 1, 'note saved');
      assert(notes[0].text.startsWith('Felt calm'), notes[0].text);
    },
  },
  {
    name: 'Calendar: note card with time, Edit and ▶ Play; long text shortened until Show all',
    run: async () => {
      await resetAppDb();
      const long = 'Word '.repeat(60).trim();
      await withRepo('2026-12-20T13:45', () => repo.saveNote({ text: long, source: 'dictation', audio: { blob: new Blob(['x']), durationSec: 30 } }));
      await loadApp('#calendar', { now: '2026-12-20T18:00', fresh: false });
      await waitFor(() => $('.note-card'), 'note card');
      const card = $('.note-card');
      assertEq(card.querySelector('.card-time').textContent.trim(), '13:45', 'time');
      assert(card.querySelector('.note-body').textContent.endsWith('…'), 'shortened');
      card.querySelector('[data-action="toggle-card"]').click(); await sleep(150);
      assertEq($('.note-card .note-body').textContent, long, 'full text');
      assert($('.note-card [data-action="play-note"]'), '▶ Play');
    },
  },
  {
    name: 'Calendar: edit a note (auto-saved), delete asks to confirm',
    run: async () => {
      await resetAppDb();
      await withRepo('2026-12-20T13:45', () => repo.saveNote({ text: 'first words', source: 'dictation' }));
      await loadApp('#calendar', { now: '2026-12-20T18:00', fresh: false });
      await waitFor(() => $('.note-card'), 'note card');
      await act('edit-note', null, 200);
      assertEq($('.calendar-screen').dataset.view, 'note', 'editor');
      await typeNote('better words');
      await act('note-done', null, 200);
      assert($('.note-card').textContent.includes('better words'), 'updated card');
      await act('edit-note', null, 200);
      await act('note-delete', null, 150);
      assert($('[data-action="note-delete-confirm"]'), 'confirm shown');
      await act('note-delete-cancel', null, 150);
      assert(noteText(), 'back in editor');
      await act('note-delete', null, 150);
      await act('note-delete-confirm', null, 300);
      assert(!$('.note-card'), 'note gone');
      assertEq((await liveNotes()).length, 0, 'deleted in data');
    },
  },
  {
    name: 'Settings: recordings count; delete older than 30 days with confirmation',
    run: async () => {
      await resetAppDb();
      await withRepo('2026-11-01T09:00', async () => {
        await repo.saveNote({ text: 'old', source: 'dictation', audio: { blob: new Blob(['1234']), durationSec: 1 } });
        at('2026-12-19T09:00');
        await repo.saveNote({ text: 'new', source: 'dictation', audio: { blob: new Blob(['56']), durationSec: 1 } });
      });
      // Both recordings count as backed up (Step 3c: only backed-up ones may be deleted)
      await withRepo('2026-12-20T09:00', async () => {
        for (const a of await db.getAll('audio')) await db.put('backup', { key: `audio:${a.id}`, fileId: 'f' });
      });
      await loadApp('#settings', { now: '2026-12-20T10:00', fresh: false });
      await waitFor(() => $('.rec-stats'), 'stats');
      assert($('.rec-stats').textContent.includes('2'), $('.rec-stats').textContent);
      $('[data-action="cleanup-choose"][data-days="30"]').click(); await sleep(200);
      assert($('.confirm-box').textContent.includes('Delete 1 backed-up recording'), $('.confirm-box').textContent);
      await act('cleanup-confirm', null, 300);
      assert($('.notice').textContent.includes('Deleted 1 recording'), $('.notice').textContent);
      assert($('.rec-stats').textContent.includes(': 1'), $('.rec-stats').textContent);
      const notes = await liveNotes();
      assertEq(notes.map((n) => n.text).sort(), ['new', 'old'], 'texts kept');
    },
  },
  {
    name: 'Settings: Gemini key placeholder saves on this device only',
    run: async () => {
      await loadApp('#settings', { now: '2026-12-20T10:00' });
      await waitFor(() => $('#gemini-key'), 'key box');
      assertEq($('#gemini-key').type, 'password', 'hidden while typing');
      $('#gemini-key').value = 'test-key-123';
      await act('key-save', null, 200);
      assert($('.notice').textContent.includes('saved'), 'confirmation');
      const meta = await readStore('meta');
      assertEq(meta.find((m) => m.key === 'setting:gemini_api_key')?.value, 'test-key-123', 'stored in meta');
      await loadApp('#settings', { now: '2026-12-20T10:00', fresh: false });
      await waitFor(() => $('#gemini-key'), 'key box');
      assertEq($('#gemini-key').value, 'test-key-123', 'still there after reopening');
    },
  },
  {
    name: 'Voice note flows run without JavaScript errors',
    run: async () => {
      await loadApp('', { now: '2026-12-20T10:00' });
      fakeVoice();
      await recordNote();
      await typeNote('x', 600);
      await act('note-done', null, 200);
      await finishRound();
      await act('edit-note', null, 200);
      await act('note-done', null, 200);
      assert(appErrors.length === 0, appErrors.join(' | '));
      assert(!$('.error-box'), $('.error-box')?.textContent);
    },
  },
];

function textNoSpace(el) { return el.textContent.replace(/\s+/g, ' '); }
