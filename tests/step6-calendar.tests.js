/* =========================================================================
   step6-calendar.tests.js — Calendar, day timeline, updating check-ins,
   adverse highlighting. Logic tests use made-up answers; screen tests
   seed the app's test database with check-ins at known times.
   ========================================================================= */

import {
  assert, assertEq, sleep, appErrors, $, $$, loadApp, resetAppDb, waitFor, tap, act, tapValue, settle,
  questionKeys, view, screenTitle, liveAnswers, readStore, APP_DB,
} from './helpers.js';
import * as db from '../js/storage/db.js';
import * as repo from '../js/storage/repository.js';
import { setClock } from '../js/logic/time.js';
import { getUnit } from '../js/logic/questions.js';
import { entryLines, buildTimeline, notCaptured, editorUnits } from '../js/logic/day-view.js';

// ---------- logic helpers -------------------------------------------------

let ms = 1;
function ans(category, value, { item = null, status = 'answered', entry = 'e1' } = {}) {
  return { category, item, value, status, entry_id: entry, created_ms: ms++, day: '2026-12-20', deleted: false };
}
const lineFor = (lines, key) => lines.find((l) => l.key === key);

// ---------- seeding the app's test database --------------------------------

/**
 * checkIns: [{ at: '2026-12-20T08:00', answers: [[key, value], …] }]
 * skips:    [[key, day, 'skipped' | 'skipped_day'], …]
 * Returns the entry ids, in order.
 */
async function seed(checkIns, skips = []) {
  await resetAppDb();
  db.configureDb(APP_DB);
  const ids = [];
  for (const c of checkIns) {
    setClock(() => new Date(c.at));
    await repo.endActiveEntry();
    let entryId = null;
    for (const [key, value] of c.answers) entryId = (await repo.recordAnswer(getUnit(key), value)).entry_id;
    ids.push(entryId);
  }
  for (const [key, day, status] of skips) await repo.recordSkip(getUnit(key), day, status);
  await repo.endActiveEntry();
  await db.close();
  return ids;
}

const MORNING = { at: '2026-12-20T08:00', answers: [['medication', 7], ['sleep', 4], ['sleep_hours', '5'], ['focus', 'mostly_focused'], ['mood', 'good']] };
const AFTERNOON = { at: '2026-12-20T15:30', answers: [['focus', 'scattered'], ['mood', 'neutral'], ['appetite', 'reduced']] };
const YESTERDAY = { at: '2026-12-19T09:00', answers: [['focus', 'locked_in']] };

async function openCalendar(now = '2026-12-20T18:00') {
  await loadApp('#calendar', { fresh: false, now });
  await waitFor(() => $('.calendar-screen[data-view]'), 'calendar to load');
}
const cardTimes = () => $$('.card .card-time').map((e) => e.textContent.trim());
const cardText = (i) => $$('.card')[i]?.textContent.replace(/\s+/g, ' ').trim() || '';

export const STEP6_TESTS = [
  // ---------------- logic ----------------
  {
    name: 'Follow-ups are merged into one line: "4 Good (7 h)", "Noticeable (Headache, Dry mouth)"',
    run: async () => {
      const lines = entryLines([ans('sleep', 4), ans('sleep_hours', '7'), ans('physical', 'noticeable'), ans('physical_symptoms', ['headache', 'dry_mouth'])]);
      assertEq(lineFor(lines, 'sleep').text, '4 Good (7 h)', 'sleep line');
      assertEq(lineFor(lines, 'physical').text, 'Noticeable (Headache, Dry mouth)', 'physical line');
    },
  },
  {
    name: 'Adverse rules match the approved list (spot checks across every category)',
    run: async () => {
      const a = (category, value, opts) => lineFor(entryLines([ans(category, value, opts)]), opts?.item ? `${category}.${opts.item}` : category).adverse;
      assert(a('medication', 'not_taken') && !a('medication', 7), 'medication');
      assert(a('sleep', 2) && !a('sleep', 3), 'sleep quality');
      assert(a('starting_tasks', 1) && a('starting_tasks', 2) && !a('starting_tasks', 3), 'starting tasks');
      assert(a('focus', 'scattered') && a('focus', 'distracted') && a('focus', 'hyperfocused') && !a('focus', 'locked_in'), 'focus');
      assert(a('mood', 'flat_numb') && a('mood', 'elevated') && !a('mood', 'good') && !a('mood', 'neutral'), 'mood');
      assert(a('physical', 'strong') && !a('physical', 'mild'), 'physical');
      assert(a('appetite', 'forced') && !a('appetite', 'normal'), 'appetite');
      assert(a('wear_off', 'crash') && !a('wear_off', 'smooth'), 'wear-off');
      assert(a('autistic_traits', 'more', { item: 'masking' }) && !a('autistic_traits', 'less', { item: 'masking' }), 'masking: more is concern');
      assert(a('autistic_traits', 'less', { item: 'social_energy' }) && !a('autistic_traits', 'more', { item: 'social_energy' }), 'social energy: less is concern');
      assert(a('autistic_traits', 'close', { item: 'overload' }) && !a('autistic_traits', 'none', { item: 'overload' }), 'overload');
    },
  },
  {
    name: 'Short sleep (≤5 h) makes the sleep line adverse; Mild physical symptoms do not',
    run: async () => {
      const l1 = entryLines([ans('sleep', 4), ans('sleep_hours', '5')]);
      assert(lineFor(l1, 'sleep').adverse, '4 Good but 5 h should be adverse');
      const l2 = entryLines([ans('physical', 'mild'), ans('physical_symptoms', ['headache'])]);
      assert(!lineFor(l2, 'physical').adverse, 'Mild + headache should not be adverse');
    },
  },
  {
    name: 'Timeline: check-ins sorted by time; empty check-ins left out',
    run: async () => {
      const entries = [
        { id: 'e2', time: '2026-12-20T15:30:00+08:00' }, { id: 'e1', time: '2026-12-20T08:00:00+08:00' },
        { id: 'e3', time: '2026-12-20T12:00:00+08:00' },
      ];
      const cards = buildTimeline(entries, [ans('focus', 'good', { entry: 'e1' }), ans('mood', 'good', { entry: 'e2' })]);
      assertEq(cards.map((c) => c.clock), ['08:00', '15:30'], 'card times');
    },
  },
  {
    name: 'Not captured: unanswered first, skipped / not today LAST',
    run: async () => {
      const list = notCaptured([ans('focus', null, { status: 'skipped' }), ans('medication', 7), ans('sleep', 3)]);
      const keys = list.map((x) => x.unit.key);
      assertEq(keys[keys.length - 1], 'focus', 'skipped focus is last');
      assert(!keys.includes('medication') && !keys.includes('sleep'), 'answered ones excluded');
    },
  },
  {
    name: 'Updating a check-in: its own answers first, the day\'s skipped questions last',
    run: async () => {
      const entryA = [ans('mood', 'good'), ans('focus', 'scattered')];
      const day = [...entryA, ans('appetite', null, { status: 'skipped' }), ans('sleep', null, { status: 'skipped_day' })];
      const { answeredHere, skipped } = editorUnits(entryA, day);
      assertEq(answeredHere.map((u) => u.key), ['focus', 'mood'], 'answered here (usual order)');
      assertEq(skipped.map((u) => u.key), ['sleep', 'appetite'], 'skipped last');
    },
  },
  // ---------------- data ----------------
  {
    name: 'Deleting a check-in hides it and its answers (kept, marked deleted)',
    run: async () => {
      const [id] = await seed([MORNING]);
      db.configureDb(APP_DB);
      await repo.deleteEntry(id);
      assertEq((await repo.getDay('2026-12-20')).answers.length, 0, 'visible answers');
      assert((await readStore('answers')).every((a) => a.deleted), 'all answers marked deleted');
      await db.close();
    },
  },
  {
    name: 'Answering into an earlier check-in uses that check-in\'s time',
    run: async () => {
      const [id] = await seed([MORNING]);
      db.configureDb(APP_DB);
      setClock(() => new Date('2026-12-20T18:00'));
      const a = await repo.recordAnswerInEntry(id, getUnit('appetite'), 'normal');
      assertEq([a.entry_id, a.time.slice(0, 16)], [id, '2026-12-20T08:00'], 'entry and time');
      await db.close();
    },
  },
  // ---------------- screen ----------------
  {
    name: 'Calendar: month grid for Dec 2026, today marked, dots on days with check-ins',
    run: async () => {
      await seed([YESTERDAY, MORNING]);
      await openCalendar();
      assert($('.cal-title').textContent.includes('2026'), 'month title');
      assert($('.cal-cell.today')?.textContent.trim() === '20', 'today = 20');
      assert($('.cal-cell.selected')?.textContent.trim() === '20', 'selected = 20');
      const dots = $$('.cal-cell.has-entries').map((c) => c.textContent.trim());
      assertEq(dots, ['19', '20'], 'days with dots');
    },
  },
  {
    name: 'Day timeline: one card per check-in, in time order',
    run: async () => {
      await seed([AFTERNOON, MORNING]);
      await openCalendar();
      assertEq(cardTimes(), ['08:00', '15:30'], 'cards');
      assert($('[data-action="check-in-again"]'), 'Check in again visible');
      assertEq($$('[data-action="edit-entry"]').length, 2, 'Update answers on each card');
    },
  },
  {
    name: 'Collapsed cards show concerns only; "Show all" reveals every answer',
    run: async () => {
      await seed([MORNING, AFTERNOON]);
      await openCalendar();
      // Morning: sleep 5 h is a concern; other 3 lines are fine
      assert(cardText(0).includes('Sleep last night') && cardText(0).includes('+ 3 other answers'), cardText(0));
      assert(!cardText(0).includes('Mood'), 'non-concerns hidden when collapsed');
      // Afternoon: focus scattered + appetite reduced are concerns
      assertEq($$('.card')[1].querySelectorAll('.tl-line.adverse').length, 2, 'afternoon concerns');
      $$('[data-action="toggle-card"]')[0].click(); await sleep(150);
      assert(cardText(0).includes('Mood') && cardText(0).includes('Good'), 'expanded shows all');
    },
  },
  {
    name: 'A check-in with no concerns shows "No concerns · N answers"',
    run: async () => {
      await seed([{ at: '2026-12-20T09:00', answers: [['focus', 'locked_in'], ['mood', 'good']] }]);
      await openCalendar();
      assert(cardText(0).includes('No concerns · 2 answers'), cardText(0));
    },
  },
  {
    name: '‹ › arrows step one day; tapping a date in the grid opens that day',
    run: async () => {
      await seed([YESTERDAY, MORNING]);
      await openCalendar();
      await act('day-prev');
      assertEq(cardTimes(), ['09:00'], 'yesterday cards');
      assert($('.day-nav-title').textContent.includes('Yesterday'), 'heading');
      await act('day-next');
      assertEq(cardTimes(), ['08:00'], 'back to today');
      $('[data-action="pick-day"][data-day="2026-12-19"]').click(); await sleep(150);
      assertEq(cardTimes(), ['09:00'], 'picked 19th');
      await act('month-prev');
      assert(!$('[data-day="2026-12-19"]') && $('[data-day="2026-11-01"]'), 'shows November');
    },
  },
  {
    name: 'Update answers: that check-in\'s answers first, skipped questions last',
    run: async () => {
      const [, pm] = await seed([MORNING, AFTERNOON], [['starting_tasks', '2026-12-20', 'skipped']]);
      await openCalendar();
      $$('[data-action="edit-entry"]')[1].click(); await sleep(200);
      assertEq($('.calendar-screen').dataset.view, 'edit', 'view');
      assertEq(questionKeys(), ['focus', 'mood', 'appetite', 'starting_tasks'], 'questions');
      assert($('.section-title').textContent.includes('Skipped'), 'skipped heading');
      assert(pm, 'afternoon id');
    },
  },
  {
    name: 'Changing an answer in one check-in leaves the other check-in untouched',
    run: async () => {
      const [am, pm] = await seed([MORNING, AFTERNOON]);
      await openCalendar();
      $$('[data-action="edit-entry"]')[1].click(); await sleep(200);
      await tap('focus', 'locked_in', 200);
      const focus = (await liveAnswers()).filter((a) => a.category === 'focus');
      assertEq(focus.find((a) => a.entry_id === pm).value, 'locked_in', 'afternoon corrected');
      assertEq(focus.find((a) => a.entry_id === am).value, 'mostly_focused', 'morning unchanged');
      assertEq(focus.length, 2, 'no duplicates');
    },
  },
  {
    name: 'Answering a skipped question while updating saves it into that check-in',
    run: async () => {
      const [, pm] = await seed([MORNING, AFTERNOON], [['starting_tasks', '2026-12-20', 'skipped']]);
      await openCalendar();
      $$('[data-action="edit-entry"]')[1].click(); await sleep(200);
      await tap('starting_tasks', 4, 200);
      const a = (await liveAnswers()).find((x) => x.category === 'starting_tasks' && x.status === 'answered');
      assertEq([a.entry_id, a.time.slice(11, 16)], [pm, '15:30'], 'saved into afternoon check-in');
    },
  },
  {
    name: 'Change time of a check-in (to yesterday 9:15 PM) moves it to that day',
    run: async () => {
      await seed([MORNING, AFTERNOON]);
      await openCalendar();
      $$('[data-action="edit-entry"]')[1].click(); await sleep(200);
      await act('edit-time');
      await tapValue('tp-day', '2026-12-19'); await tapValue('tp-hour', '21'); await tapValue('tp-min', '15');
      await act('tp-apply', null, 250);
      assertEq($('.calendar-screen').dataset.view, 'edit', 'back in editor');
      assert($('.screen-header .sub').textContent.includes('21:15'), $('.screen-header .sub').textContent);
      await act('edit-done');
      assertEq(cardTimes(), ['21:15'], 'now on the 19th');
    },
  },
  {
    name: 'Delete check-in asks to confirm; Cancel keeps it, Delete removes it',
    run: async () => {
      await seed([MORNING, AFTERNOON]);
      await openCalendar();
      $$('[data-action="edit-entry"]')[0].click(); await sleep(200);
      await act('edit-delete');
      assertEq($('.calendar-screen').dataset.view, 'delete', 'confirm view');
      await act('cancel-delete');
      await act('edit-done');
      assertEq(cardTimes(), ['08:00', '15:30'], 'still two');
      $$('[data-action="edit-entry"]')[0].click(); await sleep(200);
      await act('edit-delete'); await act('confirm-delete', null, 250);
      assertEq(cardTimes(), ['15:30'], 'morning deleted');
    },
  },
  {
    name: 'Check in again (today) opens Log with the 5 anytime questions as a NEW check-in',
    run: async () => {
      const [am] = await seed([MORNING]);
      await openCalendar('2026-12-20T08:02'); // within 5 min of the morning check-in
      await act('check-in-again', null, 300);
      await waitFor(() => view() === 'round', 'log round');
      assertEq(questionKeys(), ['starting_tasks', 'focus', 'mood', 'physical'], 'questions');
      await tap('focus', 'scattered');
      const f = (await liveAnswers()).filter((a) => a.category === 'focus');
      assert(f.find((a) => a.value === 'scattered').entry_id !== am, 'separate check-in even within 5 min');
    },
  },
  {
    name: 'Check in again (past day) asks the time first, then saves a back-dated check-in',
    run: async () => {
      await seed([YESTERDAY]);
      await openCalendar();
      await act('day-prev');
      await act('check-in-again');
      assertEq($('.calendar-screen').dataset.view, 'time', 'time picker first');
      await tapValue('tp-hour', '14'); await tapValue('tp-min', '30');
      await act('tp-apply', null, 300);
      await waitFor(() => view() === 'round', 'log round');
      assertEq(screenTitle(), 'Yesterday', 'Log shows yesterday');
      await tap('mood', 'anxious');
      const a = (await liveAnswers()).find((x) => x.category === 'mood');
      assertEq([a.day, a.time.slice(11, 16)], ['2026-12-19', '14:30'], 'saved back-dated');
    },
  },
  {
    name: '"Not captured yet" lists missing questions, skipped last',
    run: async () => {
      await seed([MORNING], [['appetite', '2026-12-20', 'skipped']]);
      await openCalendar();
      const items = $$('[data-action="answer-missing"]').map((b) => b.textContent.trim());
      assert(items[items.length - 1].startsWith('Appetite') && items[items.length - 1].includes('skipped'), items.join(' | '));
      assert(!items.some((t) => t.startsWith('Medication')), 'answered medication not listed');
    },
  },
  {
    name: 'Log "All done": shows today\'s check-ins; Check in again names its 5 questions; skipped is a small link',
    run: async () => {
      await seed([MORNING, AFTERNOON], [['starting_tasks', '2026-12-20', 'skipped']]);
      await loadApp('', { fresh: false, now: '2026-12-20T16:00' });
      while (view() === 'round') { await act('next'); await settle(); }
      assertEq(view(), 'done', 'done view');
      assertEq($$('.log-screen .card').length, 2, 'timeline cards under All done');
      const again = $('[data-action="again"]');
      assert(again.textContent.includes('focus') && again.textContent.includes('appetite'), again.textContent);
      const skippedBtn = $$('[data-action="continue"]').find((b) => b.textContent.includes('skipped'));
      assert(skippedBtn && skippedBtn.classList.contains('link-btn'), 'Answer skipped should be a link');
    },
  },
  {
    name: 'Update answers from the Log timeline opens that check-in in the Calendar',
    run: async () => {
      await seed([MORNING]);
      await loadApp('', { fresh: false, now: '2026-12-20T16:00' });
      while (view() === 'round') { await act('next'); await settle(); }
      $('.log-screen [data-action="edit-entry"]').click();
      await waitFor(() => $('.calendar-screen[data-view="edit"]'), 'calendar editor');
      assert($('.screen-header .sub').textContent.includes('08:00'), 'editing the 08:00 check-in');
    },
  },
  {
    name: 'Calendar flows run without JavaScript errors',
    run: async () => {
      await seed([MORNING, AFTERNOON]);
      await openCalendar();
      $$('[data-action="toggle-card"]')[1].click(); await sleep(100);
      $$('[data-action="edit-entry"]')[1].click(); await sleep(200);
      await tap('mood', 'good', 200);
      await act('edit-done');
      assert(appErrors.length === 0, appErrors.join(' | '));
      assert(!$('.error-box'), $('.error-box')?.textContent);
    },
  },
];
