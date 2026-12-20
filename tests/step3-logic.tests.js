/* =========================================================================
   step3-logic.tests.js — which questions are asked, when, in what order.
   Pure logic (js/logic/questions.js) with made-up answers; no screen.
   ========================================================================= */

import { assert, assertEq } from './helpers.js';
import {
  UNITS, topLevelUnits, getUnit, stateOf, buildQueue, paginate, isEvening, isCaptured, daySummary,
} from '../js/logic/questions.js';

const DAY = '2026-12-20';
const at = (hhmm, day = DAY) => new Date(`${day}T${hhmm}`);

let ms = 1;
// A fake saved answer
function ans(category, value, { item = null, status = 'answered' } = {}) {
  return { category, item, value, status, created_ms: ms++, day: DAY, deleted: false };
}
const keys = (units) => units.map((u) => u.key);
const MORNING_ANYTIME = ['medication', 'sleep', 'starting_tasks', 'focus', 'mood', 'physical', 'appetite'];
const TRAITS = ['sensory', 'routine', 'social_energy', 'masking', 'repetitive', 'overload'].map((t) => `autistic_traits.${t}`);

export const STEP3_LOGIC_TESTS = [
  {
    name: '14 main questions (8 categories + 6 traits) and 3 follow-ups',
    run: async () => {
      assertEq(keys(topLevelUnits()), [...MORNING_ANYTIME, 'wear_off', ...TRAITS], 'main questions');
      assertEq(keys(UNITS.filter((u) => u.parentKey)), ['sleep_hours', 'physical_symptoms', 'wear_off_time'], 'follow-ups');
    },
  },
  {
    name: 'Medication tiles: 6 AM–7 PM up front (hours only), other 10 hours hidden',
    run: async () => {
      const m = getUnit('medication').hours;
      assertEq(m.main, [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19], 'main hours');
      assertEq(m.other, [20, 21, 22, 23, 0, 1, 2, 3, 4, 5], 'other hours');
      const w = getUnit('wear_off_time').hours;
      assertEq(w.main, [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23], 'wear-off main hours');
      assertEq(w.other.length, 12, 'wear-off other hours count');
    },
  },
  {
    name: 'Morning, nothing logged: 7 questions in order, no evening ones, screens of 4 + 3',
    run: async () => {
      const q = buildQueue(DAY, [], at('10:00'));
      assertEq(keys(q), MORNING_ANYTIME, 'queue');
      assertEq(paginate(q).map((p) => p.length), [4, 3], 'screen sizes');
    },
  },
  {
    name: 'Evening (6 PM default) adds wear-off + 6 traits → screens of 4,4,4,2',
    run: async () => {
      assert(!isEvening(DAY, at('17:59'), []), '17:59 should not be evening');
      assert(isEvening(DAY, at('18:00'), []), '18:00 should be evening');
      const q = buildQueue(DAY, [], at('18:00'));
      assertEq(keys(q), [...MORNING_ANYTIME, 'wear_off', ...TRAITS], 'queue');
      assertEq(paginate(q).map((p) => p.length), [4, 4, 4, 2], 'screen sizes');
    },
  },
  {
    name: 'Medication at 7 AM → evening questions from 3 PM (8 h later, earlier than 6 PM)',
    run: async () => {
      const a = [ans('medication', 7)];
      assert(!isEvening(DAY, at('14:59'), a), '14:59 should not be evening');
      assert(isEvening(DAY, at('15:00'), a), '15:00 should be evening');
      const late = [ans('medication', 12)]; // 12 + 8 = 20 > 18 → 6 PM still applies
      assert(isEvening(DAY, at('18:00'), late), 'medication at noon: evening still starts 6 PM');
    },
  },
  {
    name: 'Past and future days: evening questions always included',
    run: async () => {
      assert(isEvening('2026-12-19', at('09:00'), []), 'yesterday');
      assert(isEvening('2026-12-21', at('09:00'), []), 'tomorrow');
    },
  },
  {
    name: 'Medication "Not taken today" → no wear-off question, even in the evening',
    run: async () => {
      const q = buildQueue(DAY, [ans('medication', 'not_taken')], at('20:00'));
      assert(!keys(q).includes('wear_off'), `wear_off should be excluded: ${keys(q)}`);
      assert(!keys(q).includes('medication'), 'medication is answered');
    },
  },
  {
    name: 'Answered questions are not asked again; skipped come LAST; "Not today" never',
    run: async () => {
      const a = [
        ans('medication', 7),
        ans('sleep', null, { status: 'skipped' }),
        ans('focus', null, { status: 'skipped_day' }),
      ];
      assertEq(keys(buildQueue(DAY, a, at('10:00'))), ['starting_tasks', 'mood', 'physical', 'appetite', 'sleep'], 'queue');
    },
  },
  {
    name: 'Skipped questions keep coming back (every time) until answered',
    run: async () => {
      const a = [ans('sleep', null, { status: 'skipped' })];
      assert(keys(buildQueue(DAY, a, at('11:00'))).includes('sleep'), 'skipped sleep should come back');
      a.push(ans('sleep', 4));
      assert(!keys(buildQueue(DAY, a, at('12:00'))).includes('sleep'), 'answered sleep should not come back');
    },
  },
  {
    name: 'Wear-off "Not yet" is not counted as captured → asked again later',
    run: async () => {
      const a = [ans('medication', 7), ans('wear_off', 'not_yet')];
      assert(!isCaptured(getUnit('wear_off'), a), 'not_yet should not be captured');
      assert(keys(buildQueue(DAY, a, at('19:00'))).includes('wear_off'), 'wear_off should be asked again');
    },
  },
  {
    name: '"Answer again" asks the 5 repeatable questions, even if answered',
    run: async () => {
      const a = MORNING_ANYTIME.map((k) => ans(k, 1));
      assertEq(keys(buildQueue(DAY, a, at('15:00'), 'again')), ['starting_tasks', 'focus', 'mood', 'physical', 'appetite'], 'queue');
    },
  },
  {
    name: 'Latest answer wins; an answer beats a skip',
    run: async () => {
      const a = [ans('focus', 'scattered'), ans('focus', null, { status: 'skipped' }), ans('focus', 'locked_in')];
      const s = stateOf(getUnit('focus'), a);
      assertEq([s.status, s.answer.value], ['answered', 'locked_in'], 'state');
    },
  },
  {
    name: 'Autistic traits are tracked separately per trait',
    run: async () => {
      const a = [ans('autistic_traits', 'more', { item: 'masking' })];
      assertEq(stateOf(getUnit('autistic_traits.masking'), a).answer.value, 'more', 'masking');
      assertEq(stateOf(getUnit('autistic_traits.sensory'), a).status, 'pending', 'sensory');
    },
  },
  {
    name: '"All done" summary counts skipped, waiting and later-today questions',
    run: async () => {
      const a = [ans('medication', 9), ans('sleep', null, { status: 'skipped' })];
      // 10:00, med 9 → evening from 17:00. Pending now: 5 anytime. Later: wear_off + 6 traits.
      assertEq(daySummary(DAY, a, at('10:00')), { skipped: 1, pendingDue: 5, laterToday: 7 }, 'summary');
    },
  },
];
