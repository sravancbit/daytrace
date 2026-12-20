/* =========================================================================
   step3-storage.tests.js — saving data on the device (repository.js).
   Uses its own database "daytrace-unit"; real data is never touched.
   ========================================================================= */

import { assert, assertEq } from './helpers.js';
import * as db from '../js/storage/db.js';
import * as repo from '../js/storage/repository.js';
import { setClock } from '../js/logic/time.js';
import { getUnit } from '../js/logic/questions.js';

const UNIT_DB = 'daytrace-unit';
let clockMs = 0;
const setNow = (iso) => { clockMs = new Date(iso).getTime(); };
const advanceMin = (m) => { clockMs += m * 60000; };

async function freshDb(startIso = '2026-12-20T10:00') {
  db.configureDb(UNIT_DB);
  await db.deleteDatabase();
  setNow(startIso);
  setClock(() => new Date(clockMs));
}

const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;

export const STEP3_STORAGE_TESTS = [
  {
    name: 'Saving an answer creates a check-in entry with all agreed fields',
    run: async () => {
      await freshDb();
      const a = await repo.recordAnswer(getUnit('focus'), 'locked_in');
      for (const f of ['id', 'user_id', 'entry_id', 'day', 'time', 'category', 'item', 'value', 'status', 'created_at', 'updated_at', 'deleted']) {
        assert(f in a, `answer missing field ${f}`);
      }
      assert(a.user_id.startsWith('local-'), `user_id ${a.user_id}`);
      assertEq([a.day, a.category, a.value, a.status, a.deleted], ['2026-12-20', 'focus', 'locked_in', 'answered', false], 'answer');
      assert(ISO_WITH_OFFSET.test(a.time), `time should include timezone: ${a.time}`);
      const entry = await db.get('entries', a.entry_id);
      assert(entry && entry.user_id === a.user_id && entry.day === '2026-12-20', 'entry missing or wrong');
    },
  },
  {
    name: 'Same user id every time (stable across saves)',
    run: async () => {
      await freshDb();
      const u1 = await repo.getUserId();
      const u2 = await repo.getUserId();
      assertEq(u1, u2, 'user id');
    },
  },
  {
    name: 'Taps within 5 minutes → one entry; after 5 minutes idle → a new entry',
    run: async () => {
      await freshDb();
      const a1 = await repo.recordAnswer(getUnit('focus'), 'scattered');
      advanceMin(4);
      const a2 = await repo.recordAnswer(getUnit('mood'), 'good');
      assertEq(a1.entry_id, a2.entry_id, 'within 4 min should share an entry');
      advanceMin(6);
      const a3 = await repo.recordAnswer(getUnit('appetite'), 'normal');
      assert(a3.entry_id !== a2.entry_id, 'after 6 min idle should be a new entry');
    },
  },
  {
    name: 'Correcting an answer changes its value (no duplicate record)',
    run: async () => {
      await freshDb();
      const a = await repo.recordAnswer(getUnit('focus'), 'scattered');
      await repo.updateAnswerValue(a.id, 'locked_in');
      const { answers } = await repo.getDay('2026-12-20');
      assertEq(answers.map((x) => x.value), ['locked_in'], 'answers');
    },
  },
  {
    name: 'Removing an answer hides it but keeps the record (marked deleted, for future sync)',
    run: async () => {
      await freshDb();
      const a = await repo.recordAnswer(getUnit('focus'), 'scattered');
      await repo.removeAnswer(a.id);
      assertEq((await repo.getDay('2026-12-20')).answers.length, 0, 'visible answers');
      assertEq((await db.get('answers', a.id)).deleted, true, 'stored deleted flag');
    },
  },
  {
    name: 'Skipping the same question twice keeps one skip record; "Not today" updates it',
    run: async () => {
      await freshDb();
      await repo.recordSkip(getUnit('sleep'), '2026-12-20', 'skipped');
      await repo.recordSkip(getUnit('sleep'), '2026-12-20', 'skipped');
      await repo.recordSkip(getUnit('sleep'), '2026-12-20', 'skipped_day');
      const { answers } = await repo.getDay('2026-12-20');
      assertEq(answers.map((x) => x.status), ['skipped_day'], 'skip records');
    },
  },
  {
    name: 'Back-dating a check-in moves its answers to the chosen day and time',
    run: async () => {
      await freshDb();
      const a = await repo.recordAnswer(getUnit('focus'), 'scattered');
      await repo.setEntryTime(a.entry_id, new Date('2026-12-19T21:30'));
      assertEq((await repo.getDay('2026-12-20')).answers.length, 0, 'answers left on 20th');
      const moved = (await repo.getDay('2026-12-19')).answers;
      assertEq(moved.length, 1, 'answers on 19th');
      assert(moved[0].time.startsWith('2026-12-19T21:30'), `time ${moved[0].time}`);
      assertEq((await db.get('entries', a.entry_id)).time_overridden, true, 'entry marked overridden');
    },
  },
  {
    name: 'A new check-in can start at a chosen (future) time',
    run: async () => {
      await freshDb();
      const a = await repo.recordAnswer(getUnit('focus'), 'scattered', { time: new Date('2026-12-21T08:00') });
      assertEq(a.day, '2026-12-21', 'day');
      assert(a.time.startsWith('2026-12-21T08:00'), `time ${a.time}`);
    },
  },
  {
    name: 'Data survives closing and reopening the database (persistence)',
    run: async () => {
      await freshDb();
      await repo.recordAnswer(getUnit('mood'), 'good');
      await db.close();
      const { answers } = await repo.getDay('2026-12-20');
      assertEq(answers.map((x) => x.value), ['good'], 'after reopen');
    },
  },
  {
    name: 'Multi-select answers are saved as a list',
    run: async () => {
      await freshDb();
      const a = await repo.recordAnswer(getUnit('physical_symptoms'), ['headache', 'dry_mouth']);
      assertEq((await db.get('answers', a.id)).value, ['headache', 'dry_mouth'], 'value');
    },
  },
];
