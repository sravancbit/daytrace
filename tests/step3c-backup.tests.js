/* =========================================================================
   step3c-backup.tests.js — Google Drive backup.

   The REAL apps-script/Code.gs runs against a fake Google Drive/Sheets
   (tests/fakes/apps-script-fakes.js), set as window.DAYTRACE_FAKE_BACKUP
   so the app talks to it instead of the internet.
   ========================================================================= */

import {
  assert, assertEq, sleep, appErrors, frame, $, $$, loadApp, resetAppDb, waitFor, tap, act, settle,
  view, readStore, liveAnswers, APP_DB,
} from './helpers.js';
import * as db from '../js/storage/db.js';
import * as repo from '../js/storage/repository.js';
import * as backup from '../js/backup/backup.js';
import { setClock } from '../js/logic/time.js';
import { getUnit } from '../js/logic/questions.js';
import { answerRow, noteRow, audioFileName, dayFileContent } from '../js/backup/rows.js';
import { generatePassword } from '../js/backup/password.js';
import { createFakeScript, FAKE_PASSWORD } from './fakes/apps-script-fakes.js';

const URL = 'https://script.google.com/macros/s/FAKE/exec';
const DAY_DIR = 'daytrace/2026/2026-12/2026-12-20/';

// ---------- helpers --------------------------------------------------------

async function useFake(opts) {
  const fake = await createFakeScript(opts);
  window.DAYTRACE_FAKE_BACKUP = fake.transport;
  return fake;
}

/** Run fn with the repository on the app's test database at a fixed time */
async function withRepo(at, fn) {
  db.configureDb(APP_DB);
  setClock(() => new Date(at));
  try { return await fn(); } finally { await backup.settle(); await db.close(); }
}
const at = (iso) => setClock(() => new Date(iso));
const rowsSent = (fake) => fake.requests.filter((r) => r.action === 'upsert').flatMap((r) => r.rows.map((x) => x.row));
const audioBlob = (s = 'voice-bytes') => ({ blob: new Blob([s], { type: 'audio/mp4' }), mime: 'audio/mp4', durationSec: 5 });

export const STEP3C_TESTS = [
  // ---------------- the script (fake Google) ----------------
  {
    name: 'Script refuses a wrong password, and refuses to run before it is set up',
    run: async () => {
      const fake = await createFakeScript();
      assertEq(fake.call({ password: 'nope', action: 'ping' }), { ok: false, error: 'Wrong password' }, 'wrong password');
      assertEq(fake.env.paths(), [], 'nothing written');
      const raw = await createFakeScript({ configured: false });
      assert(raw.call({ password: 'PASTE_PASSWORD_HERE', action: 'ping' }).error.includes('not set up'), 'unconfigured script');
    },
  },
  {
    name: 'Script: sheet "DayTrace data" in the daytrace folder with Entries / Answers / Voice notes tabs',
    run: async () => {
      const fake = await createFakeScript();
      const r = fake.call({ password: FAKE_PASSWORD, action: 'upsert', rows: [
        { store: 'answers', row: { id: 'a1', day: '2026-12-20', category: 'focus', value: 'scattered' } },
        { store: 'entries', row: { id: 'e1', day: '2026-12-20' } },
        { store: 'notes', row: { id: 'n1', day: '2026-12-20', text: 'hi' } },
      ] });
      assertEq(r, { ok: true, saved: 3 }, 'reply');
      assertEq(fake.env.paths(), ['daytrace/DayTrace data'], 'sheet in the folder');
      assertEq(fake.env.tabNames().sort(), ['Answers', 'Entries', 'Voice notes'], 'tabs (blank Sheet1 removed)');
      const [row] = fake.env.rows('Answers');
      assertEq([row.id, row.category, row.value], ['a1', 'focus', 'scattered'], 'row');
      assert(row.backed_up_at, 'backed_up_at filled');
    },
  },
  {
    name: 'Script: an edit updates the same row; columns not sent are left alone',
    run: async () => {
      const fake = await createFakeScript();
      const send = (rows) => fake.call({ password: FAKE_PASSWORD, action: 'upsert', rows });
      send([{ store: 'notes', row: { id: 'n1', day: '2026-12-20', text: 'first' } },
        { store: 'notes', row: { id: 'n2', day: '2026-12-20', text: 'other' } }]);
      send([{ store: 'notes', row: { id: 'n1', audio_file_name: 'x.m4a' } }]);
      send([{ store: 'notes', row: { id: 'n1', text: 'second', deleted: true } }]);
      const rows = fake.env.rows('Voice notes');
      assertEq(rows.map((r) => [r.id, r.text, r.audio_file_name, r.deleted]),
        [['n1', 'second', 'x.m4a', 'true'], ['n2', 'other', '', '']], 'rows');
    },
  },
  {
    name: 'Script: recording saved in Year › Month › Day folder, text as description; a retry does not duplicate',
    run: async () => {
      const fake = await createFakeScript();
      const req = { password: FAKE_PASSWORD, action: 'audio', note_id: 'n1', day: '2026-12-20',
        file_name: '2026-12-20_08-15-32_voice-note_abc123.m4a', mime: 'audio/mp4', base64: btoa('abc'), description: 'Felt calm' };
      assert(fake.call(req).ok, 'saved');
      assert(fake.call(req).ok, 'retry ok');
      const files = fake.env.paths().filter((p) => p.endsWith('.m4a'));
      assertEq(files, [DAY_DIR + '2026-12-20_08-15-32_voice-note_abc123.m4a'], 'one file in the day folder');
      const f = fake.env.file(files[0]);
      assertEq([f.getDescription(), f.bytes.length], ['Felt calm', 3], 'description + bytes');
      const [row] = fake.env.rows('Voice notes');
      assertEq([row.id, row.audio_file_name, row.has_recording], ['n1', '2026-12-20_08-15-32_voice-note_abc123.m4a', 'true'], 'note row');
      // Editing the note's text later updates the file description
      fake.call({ password: FAKE_PASSWORD, action: 'upsert', rows: [{ store: 'notes', row: { id: 'n1', text: 'Felt calm later' } }] });
      assertEq(f.getDescription(), 'Felt calm later', 'description follows the text');
    },
  },
  {
    name: 'Script: the day file is written once and rewritten on later changes; bad names are refused',
    run: async () => {
      const fake = await createFakeScript();
      fake.call({ password: FAKE_PASSWORD, action: 'dayfile', day: '2026-12-20', content: '{"v":1}' });
      fake.call({ password: FAKE_PASSWORD, action: 'dayfile', day: '2026-12-20', content: '{"v":2}' });
      const files = fake.env.paths().filter((p) => p.endsWith('.json'));
      assertEq(files, [DAY_DIR + '2026-12-20_day-log.json'], 'one day file');
      assertEq(fake.env.file(files[0]).content, '{"v":2}', 'latest content');
      assert(!fake.call({ password: FAKE_PASSWORD, action: 'dayfile', day: '../evil', content: '' }).ok, 'bad day refused');
      assert(!fake.call({ password: FAKE_PASSWORD, action: 'audio', day: '2026-12-20', file_name: '../x', base64: '' }).ok, 'bad file name refused');
    },
  },
  // ---------------- rows (what is sent) ----------------
  {
    name: 'Rows carry ids AND readable labels (focus, a trait, a follow-up, a multi-select)',
    run: async () => {
      const base = { day: '2026-12-20', time: '2026-12-20T08:00:00+08:00', status: 'answered', deleted: false };
      const focus = answerRow({ ...base, id: 'a1', category: 'focus', item: null, value: 'scattered' });
      assertEq([focus.category_label, focus.value_label, focus.concern], ['Focus', 'Scattered', true], 'focus');
      const trait = answerRow({ ...base, id: 'a2', category: 'autistic_traits', item: 'masking', value: 'more' });
      assertEq([trait.category, trait.item, trait.question, trait.value_label, trait.concern],
        ['autistic_traits', 'masking', getUnit('autistic_traits.masking').prompt, 'More than usual', true], 'trait');
      assert(trait.category_label && trait.category_label !== 'autistic_traits', `trait category label: ${trait.category_label}`);
      const hours = answerRow({ ...base, id: 'a3', category: 'sleep_hours', item: null, value: '7' });
      assertEq([hours.category_label, hours.value_label], [answerRow({ ...base, id: 'x', category: 'sleep', item: null, value: 4 }).category_label, '7'], 'follow-up');
      const multi = answerRow({ ...base, id: 'a4', category: 'physical_symptoms', item: null, value: ['headache', 'dry_mouth'] });
      assertEq([multi.value, multi.value_label], ['headache,dry_mouth', 'Headache, Dry mouth'], 'multi');
      const skipped = answerRow({ ...base, id: 'a5', category: 'mood', item: null, value: null, status: 'skipped' });
      assertEq([skipped.value, skipped.value_label, skipped.status], ['', '', 'skipped'], 'skipped');
    },
  },
  {
    name: 'Recording file name = date_time_voice-note_id (no colons); day file leaves deleted records out',
    run: async () => {
      const note = { id: 'n-3f9a1c22-aaaa', day: '2026-12-20', time: '2026-12-20T08:15:32+08:00' };
      assertEq(audioFileName(note, 'audio/mp4'), '2026-12-20_08-15-32_voice-note_3f9a1c.m4a', 'iPhone');
      assertEq(audioFileName(note, 'audio/webm;codecs=opus'), '2026-12-20_08-15-32_voice-note_3f9a1c.webm', 'desktop');
      const content = JSON.parse(dayFileContent('2026-12-20', {
        entries: [], notes: [{ ...note, text: 'gone', deleted: true }, { ...note, id: 'n-2', text: 'kept', deleted: false }],
        answers: [{ id: 'a1', category: 'mood', item: null, value: 'good', status: 'answered', deleted: false }],
      }));
      assertEq([content.day, content.notes.map((n) => n.text), content.answers.map((a) => a.value_label)], ['2026-12-20', ['kept'], ['Good']], 'day file');
    },
  },
  {
    name: 'Backup password: 6 random words',
    run: async () => {
      const a = generatePassword(), b = generatePassword();
      assert(/^[a-z]+(-[a-z]+){5}$/.test(a), a);
      assert(a !== b, 'different each time');
    },
  },
  // ---------------- the backup engine ----------------
  {
    name: 'Not set up: nothing is sent; wrong password: not connected',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        await repo.recordAnswer(getUnit('mood'), 'good');
        assertEq((await backup.syncNow()).skipped, true, 'skipped');
        assertEq(fake.requests.length, 0, 'no requests');
        let msg = '';
        try { await backup.connect(URL, 'wrong-password-here'); } catch (e) { msg = e.message; }
        assertEq(msg, 'Wrong password', 'error');
        assertEq(await backup.isConfigured(), false, 'not saved');
      });
    },
  },
  {
    name: 'First connect backs up everything already on the phone (rows, recordings, day files)',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-12-19T21:00', async () => {
        await repo.recordAnswer(getUnit('focus'), 'scattered');
        at('2026-12-20T08:15:32');
        await repo.endActiveEntry();
        await repo.recordAnswer(getUnit('medication'), 7);
        await repo.saveNote({ text: 'Felt calm', source: 'dictation', audio: audioBlob() });
        await backup.connect(URL, FAKE_PASSWORD);
        const r = await backup.syncNow();
        assert(r.ok, r.error);
        assertEq(fake.env.rows('Answers').map((x) => x.category).sort(), ['focus', 'medication'], 'answers');
        assertEq(fake.env.rows('Entries').length, 2, 'entries');
        const paths = fake.env.paths();
        assert(paths.includes('daytrace/2026/2026-12/2026-12-19/2026-12-19_day-log.json'), 'day file 19th');
        assert(paths.includes(DAY_DIR + '2026-12-20_day-log.json'), 'day file 20th');
        assert(paths.some((p) => /^daytrace\/2026\/2026-12\/2026-12-20\/2026-12-20_08-15-32_voice-note_\w{6}\.m4a$/.test(p)), paths.join('\n'));
        assertEq((await backup.getStatus()).waiting, 0, 'nothing waiting');
      });
    },
  },
  {
    name: 'Only changes are sent next time; an edit updates the same row',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        const a = await repo.recordAnswer(getUnit('mood'), 'good');
        await repo.recordAnswer(getUnit('focus'), 'locked_in');
        await backup.connect(URL, FAKE_PASSWORD);
        await backup.syncNow();
        fake.requests.length = 0;
        assertEq((await backup.syncNow()).sent, 0, 'nothing new');
        await repo.updateAnswerValue(a.id, 'anxious');
        await backup.syncNow();
        assertEq(rowsSent(fake).map((r) => r.id), [a.id], 'only the edited answer');
        const moods = fake.env.rows('Answers').filter((r) => r.category === 'mood');
        assertEq(moods.map((r) => [r.value, r.value_label, r.concern]), [['anxious', 'Anxious', 'true']], 'same row updated');
      });
    },
  },
  {
    name: 'Deleting: the row stays with deleted = true; the day file drops it',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        const n = await repo.saveNote({ text: 'oops', source: 'typed' });
        await backup.connect(URL, FAKE_PASSWORD);
        await backup.syncNow();
        await repo.deleteNote(n.id);
        await backup.syncNow();
        assertEq(fake.env.rows('Voice notes').map((r) => [r.text, r.deleted]), [['oops', 'true']], 'row kept, marked');
        const day = JSON.parse(fake.env.file(DAY_DIR + '2026-12-20_day-log.json').content);
        assertEq(day.notes.length, 0, 'not in the day file');
      });
    },
  },
  {
    name: 'Offline: data waits and the error is shown; it goes through when back online',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        await backup.connect(URL, FAKE_PASSWORD);
        fake.offline = true;
        await repo.recordAnswer(getUnit('mood'), 'good');
        const r = await backup.syncNow();
        assert(!r.ok, 'failed');
        let s = await backup.getStatus();
        assertEq([s.waiting > 0, s.lastError, !!s.failingSince], [true, 'No connection to Google (offline?)', true], 'status while offline');
        assertEq(await backup.failingTooLong(), null, 'no warning yet');
        at('2026-12-21T10:00'); // 25 hours later, still failing
        assert(await backup.failingTooLong(), 'warning after a day');
        fake.offline = false;
        assert((await backup.syncNow()).ok, 'back online');
        s = await backup.getStatus();
        assertEq([s.waiting, s.lastError, s.failingSince], [0, null, null], 'cleared');
        assertEq(fake.env.rows('Answers').length, 1, 'arrived');
      });
    },
  },
  {
    name: 'Turning backup off forgets the settings; reconnecting sends everything again',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        await repo.recordAnswer(getUnit('mood'), 'good');
        await backup.connect(URL, FAKE_PASSWORD);
        await backup.syncNow();
        await backup.disconnect();
        assertEq(await backup.isConfigured(), false, 'off');
        fake.requests.length = 0;
        await backup.connect(URL, FAKE_PASSWORD);
        await backup.syncNow();
        assertEq(rowsSent(fake).length, 2, 'entry + answer sent again');
        assertEq(fake.env.rows('Answers').length, 1, 'still one row');
      });
    },
  },
  // ---------------- screens ----------------
  {
    name: 'Settings: set up with the 6-word password, guide link, address → Connect → "Connected and backed up"',
    run: async () => {
      const fake = await useFake();
      await loadApp('#settings', { now: '2026-12-20T10:00' });
      await waitFor(() => $('#backup-password'), 'setup steps');
      const pw = $('#backup-password').textContent.trim();
      assert(/^[a-z]+(-[a-z]+){5}$/.test(pw), pw);
      assert($('a[href$="apps-script/SETUP.md"]'), 'guide link');
      // The script was set up with this password
      const real = await createFakeScript({ password: pw });
      window.DAYTRACE_FAKE_BACKUP = real.transport;
      $('#backup-url').value = 'not a url';
      $('#backup-url').dispatchEvent(new frame.contentWindow.Event('input', { bubbles: true }));
      await act('backup-connect', null, 300);
      assert($('.notice').textContent.includes('https://'), $('.notice').textContent);
      $('#backup-url').value = URL;
      $('#backup-url').dispatchEvent(new frame.contentWindow.Event('input', { bubbles: true }));
      await act('backup-connect', null, 300);
      await waitFor(() => $('.notice') && $('.notice').textContent.includes('Connected and backed up'), 'connected');
      assert($('.backup-state').textContent.includes('Last backed up: just now'), $('.backup-state').textContent);
      assert($('.backup-state').textContent.includes('0 waiting'), $('.backup-state').textContent);
      assert($('a[href^="https://sheets.example/"]'), 'Open sheet link');
      assertEq(fake.requests.length, 0, 'the first fake (other password) was not used');
    },
  },
  {
    name: 'Automatic: answering on the Log screen reaches the sheet without any tap on backup',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', () => backup.connect(URL, FAKE_PASSWORD));
      await loadApp('', { now: '2026-12-20T10:00', fresh: false });
      await tap('medication', 8);
      await waitFor(() => fake.env.rows('Answers').some((r) => r.category === 'medication' && r.value === '8'), 'answer in the sheet', 6000);
      await tap('medication', 9);
      await waitFor(() => fake.env.rows('Answers').some((r) => r.value === '9'), 'edit in the sheet', 6000);
      assertEq(fake.env.rows('Answers').filter((r) => r.category === 'medication').length, 1, 'same row');
    },
  },
  {
    name: 'Automatic: a voice note\'s recording lands in today\'s folder with its text as description',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', () => backup.connect(URL, FAKE_PASSWORD));
      await loadApp('', { now: '2026-12-20T10:00', fresh: false });
      frame.contentWindow.DAYTRACE_FAKE_VOICE = { text: 'Slight headache after lunch' };
      await act('voice-start', null, 150);
      await sleep(500);
      await act('voice-stop', null, 300);
      const file = await waitFor(() => fake.env.paths().find((p) => p.startsWith(DAY_DIR + '2026-12-20_10-00-') && p.endsWith('.m4a')), 'recording in Drive', 6000);
      assertEq(fake.env.file(file).getDescription(), 'Slight headache after lunch', 'description');
    },
  },
  {
    name: 'Log warns only when backup has failed for more than a day; the warning links to Settings',
    run: async () => {
      await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        await backup.connect(URL, FAKE_PASSWORD);
        await backup.settle(); // let the first backup finish before faking a day of failures
        await db.put('backup', { key: 'status', lastError: 'No connection', lastErrorAt: Date.parse('2026-12-19T08:00'), failingSince: Date.parse('2026-12-19T08:00') });
      });
      window.DAYTRACE_FAKE_BACKUP = async () => { throw new Error('No connection to Google (offline?)'); };
      await loadApp('', { now: '2026-12-20T09:30', fresh: false });
      const warn = await waitFor(() => $('.backup-warn'), 'warning');
      assert(warn.querySelector('a[href="#settings"]'), 'link to Settings');
      // Less than a day: no warning
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        await repo.setSetting('backup_url', URL); await repo.setSetting('backup_password', FAKE_PASSWORD);
        await db.put('backup', { key: 'status', lastError: 'x', failingSince: Date.parse('2026-12-20T07:00') });
      });
      await loadApp('', { now: '2026-12-20T09:30', fresh: false });
      assert(!$('.backup-warn'), 'no warning after 2.5 hours');
    },
  },
  {
    name: 'Delete old recordings only removes ones already backed up',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-11-01T09:00', async () => {
        await repo.saveNote({ text: 'old one', source: 'dictation', audio: audioBlob('1111') });
      });
      await loadApp('#settings', { now: '2026-12-20T10:00', fresh: false });
      await waitFor(() => $('.rec-stats'), 'stats');
      $('[data-action="cleanup-choose"][data-days="30"]').click(); await sleep(250);
      assert($('.notice').textContent.includes("isn't backed up yet, so nothing was deleted"), $('.notice').textContent);
      assertEq((await readStore('audio')).length, 1, 'kept');
      // Back it up, then delete
      await withRepo('2026-12-20T10:00', async () => { await backup.connect(URL, FAKE_PASSWORD); await backup.syncNow(); });
      assert(fake.env.paths().some((p) => p.endsWith('.m4a')), 'in Drive');
      await loadApp('#settings', { now: '2026-12-20T10:00', fresh: false });
      await waitFor(() => $('.rec-stats'), 'stats');
      $('[data-action="cleanup-choose"][data-days="30"]').click(); await sleep(250);
      await act('cleanup-confirm', null, 300);
      assert($('.notice').textContent.includes('Deleted 1 recording'), $('.notice').textContent);
      assertEq((await readStore('audio')).length, 0, 'deleted from the phone');
      assert(fake.env.paths().some((p) => p.endsWith('.m4a')), 'Drive copy kept');
    },
  },
  {
    name: 'Delete old recordings with some backed up and some not: only the backed-up ones go',
    run: async () => {
      await useFake();
      await resetAppDb();
      let waitingNote;
      await withRepo('2026-11-01T09:00', async () => {
        await repo.saveNote({ text: 'backed up', source: 'dictation', audio: audioBlob('aaaa') });
        await backup.connect(URL, FAKE_PASSWORD);
        await backup.syncNow();
        await backup.disconnect(); // backup off: the next recording is not backed up
        at('2026-11-02T09:00');
        await repo.endActiveEntry();
        waitingNote = await repo.saveNote({ text: 'not backed up', source: 'dictation', audio: audioBlob('bbbb') });
        // Mark the first one as backed up again (as if the connection stayed on for it)
        for (const a of await db.getAll('audio')) if (a.note_id !== waitingNote.id) await db.put('backup', { key: `audio:${a.id}`, fileId: 'f' });
      });
      await loadApp('#settings', { now: '2026-12-20T10:00', fresh: false });
      await waitFor(() => $('.rec-stats'), 'stats');
      $('[data-action="cleanup-choose"][data-days="30"]').click(); await sleep(250);
      assert($('.confirm-box').textContent.includes('1 not yet backed up will be kept'), $('.confirm-box').textContent);
      await act('cleanup-confirm', null, 300);
      const left = await readStore('audio');
      assertEq(left.map((a) => a.note_id), [waitingNote.id], 'the not-backed-up recording is kept');
    },
  },
  {
    name: 'Settings: Turn off backup asks first; nothing in Drive is touched',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', async () => {
        await repo.recordAnswer(getUnit('mood'), 'good');
        await backup.connect(URL, FAKE_PASSWORD);
        await backup.syncNow();
      });
      await loadApp('#settings', { now: '2026-12-20T10:00', fresh: false });
      await waitFor(() => $('.backup-state'), 'status');
      await act('backup-disconnect', null, 150);
      await act('backup-disconnect-cancel', null, 150);
      assert($('.backup-state'), 'still on');
      await act('backup-disconnect', null, 150);
      await act('backup-disconnect-confirm', null, 300);
      assert($('#backup-url'), 'setup shown again');
      assertEq(fake.env.rows('Answers').length, 1, 'Drive untouched');
    },
  },
  {
    name: 'Backup flows run without JavaScript errors',
    run: async () => {
      await useFake();
      await resetAppDb();
      await withRepo('2026-12-20T09:00', () => backup.connect(URL, FAKE_PASSWORD));
      await loadApp('', { now: '2026-12-20T10:00', fresh: false });
      await tap('medication', 7);
      await sleep(2500);
      await loadApp('#settings', { now: '2026-12-20T10:01', fresh: false });
      await waitFor(() => $('.backup-state'), 'status');
      await act('backup-now', null, 500);
      assert(appErrors.length === 0, appErrors.join(' | '));
      assert(!$('.error-box'), $('.error-box')?.textContent);
      delete window.DAYTRACE_FAKE_BACKUP;
    },
  },
];
