/* =========================================================================
   step6-calendar.tests.js — Calendar and day view:
     Daily tile (once-a-day questions, edit only, no times shown)
     repeatable cards (one per time answered; Edit; Answer again)
     adverse highlighting, not captured, editing / re-timing / deleting.
   Logic tests use made-up answers; screen tests seed the app's test
   database with answers at known times.
   ========================================================================= */

import {
  assert, assertEq, sleep, appErrors, $, $$, loadApp, resetAppDb, waitFor, tap, act, tapValue, settle,
  questionKeys, view, screenTitle, liveAnswers, readStore, isSelected, APP_DB,
} from './helpers.js';
import * as db from '../js/storage/db.js';
import * as repo from '../js/storage/repository.js';
import { setClock } from '../js/logic/time.js';
import { getUnit, topLevelUnits } from '../js/logic/questions.js';
import {
  entryLines, dailyTile, repeatableCards, notCaptured, cardEditorUnits, dailyEditorUnits,
} from '../js/logic/day-view.js';

// ---------- logic helpers -------------------------------------------------

let ms = 1;
function ans(category, value, { item = null, status = 'answered', entry = 'e1' } = {}) {
  return { category, item, value, status, entry_id: entry, created_ms: ms++, day: '2026-12-20', deleted: false };
}
const lineFor = (lines, key) => lines.find((l) => l.key === key);
const keysOf = (units) => units.map((u) => u.key);

// ---------- seeding the app's test database --------------------------------

/**
 * checkIns: [{ at: '2026-12-20T08:00', answers: [[key, value], …] }]
 * skips:    [[key, day, 'skipped' | 'skipped_day'], …]
 * keepActive: leave the last check-in "active" (as if just answered)
 * Returns the entry ids, in order.
 */
async function seed(checkIns, skips = [], { keepActive = false } = {}) {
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
  if (!keepActive) await repo.endActiveEntry();
  await db.close();
  return ids;
}

// Morning: 2 once-a-day answers (medication, sleep) + 2 repeatable (focus, mood)
const MORNING = { at: '2026-12-20T08:00', answers: [['medication', 7], ['sleep', 4], ['sleep_hours', '5'], ['focus', 'mostly_focused'], ['mood', 'good']] };
const AFTERNOON = { at: '2026-12-20T15:30', answers: [['focus', 'scattered'], ['mood', 'neutral'], ['appetite', 'reduced']] };
const YESTERDAY = { at: '2026-12-19T09:00', answers: [['focus', 'locked_in']] };

async function openCalendar(now = '2026-12-20T18:00') {
  await loadApp('#calendar', { fresh: false, now });
  await waitFor(() => $('.calendar-screen[data-view]'), 'calendar to load');
}
const calView = () => $('.calendar-screen')?.dataset.view;
const cards = () => $$('.card:not(.daily-tile)');
const cardTimes = () => cards().map((c) => c.querySelector('.card-time').textContent.trim());
const textOf = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const tile = () => $('.daily-tile');

export const STEP6_TESTS = [
  // ---------------- logic ----------------
  {
    name: 'Once-a-day vs repeatable: medication, sleep, wear-off, traits are daily; the other 5 repeatable',
    run: async () => {
      const daily = topLevelUnits().filter((u) => u.frequency === 'daily').map((u) => u.key);
      const rep = topLevelUnits().filter((u) => u.frequency === 'repeatable').map((u) => u.key);
      assertEq(rep, ['starting_tasks', 'focus', 'mood', 'physical', 'appetite'], 'repeatable');
      assertEq(daily.slice(0, 3), ['medication', 'sleep', 'wear_off'], 'daily (first 3)');
      assertEq(daily.length, 9, 'daily count (3 + 6 traits)');
    },
  },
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
      assert(lineFor(entryLines([ans('sleep', 4), ans('sleep_hours', '5')]), 'sleep').adverse, '4 Good but 5 h');
      assert(!lineFor(entryLines([ans('physical', 'mild'), ans('physical_symptoms', ['headache'])]), 'physical').adverse, 'Mild + headache');
    },
  },
  {
    name: 'Daily tile uses only once-a-day answers; cards only repeatable answers, sorted by time',
    run: async () => {
      const answers = [ans('medication', 7, { entry: 'e1' }), ans('focus', 'locked_in', { entry: 'e1' }),
        ans('mood', 'good', { entry: 'e2' }), ans('sleep', 3, { entry: 'e3' })];
      assertEq(dailyTile(answers).lines.map((l) => l.key), ['medication', 'sleep'], 'tile');
      const entries = [{ id: 'e2', time: '2026-12-20T15:30:00+08:00' }, { id: 'e1', time: '2026-12-20T08:00:00+08:00' },
        { id: 'e3', time: '2026-12-20T09:00:00+08:00' }];
      const c = repeatableCards(entries, answers);
      assertEq(c.map((x) => [x.clock, x.lines.map((l) => l.key)]), [['08:00', ['focus']], ['15:30', ['mood']]], 'cards (e3 has no repeatable answers)');
    },
  },
  {
    name: 'Not captured: unanswered first, skipped / not today LAST',
    run: async () => {
      const keys = notCaptured([ans('focus', null, { status: 'skipped' }), ans('medication', 7), ans('sleep', 3)]).map((x) => x.unit.key);
      assertEq(keys[keys.length - 1], 'focus', 'skipped focus is last');
      assert(!keys.includes('medication') && !keys.includes('sleep'), 'answered ones excluded');
    },
  },
  {
    name: 'Editing a card: its answers first, other repeatable next, skipped LAST (no daily questions)',
    run: async () => {
      const card = [ans('mood', 'good'), ans('focus', 'scattered'), ans('medication', 7)];
      const day = [...card, ans('appetite', null, { status: 'skipped' })];
      const { answeredHere, others, skipped } = cardEditorUnits(card, day);
      assertEq([keysOf(answeredHere), keysOf(others), keysOf(skipped)],
        [['focus', 'mood'], ['starting_tasks', 'physical'], ['appetite']], 'editor lists');
    },
  },
  {
    name: 'Editing the Daily tile: once-a-day questions, skipped LAST',
    run: async () => {
      const day = [ans('medication', 7), ans('autistic_traits', null, { item: 'masking', status: 'skipped' })];
      const { main, skipped } = dailyEditorUnits(day);
      assert(keysOf(main).includes('medication') && keysOf(main).includes('wear_off'), keysOf(main).join());
      assert(!keysOf(main).includes('focus'), 'no repeatable questions');
      assertEq(keysOf(skipped), ['autistic_traits.masking'], 'skipped last');
    },
  },
  // ---------------- data ----------------
  {
    name: 'Removing a card\'s answers keeps the other answers of that moment',
    run: async () => {
      await seed([MORNING]);
      db.configureDb(APP_DB);
      const { answers } = await repo.getDay('2026-12-20');
      await repo.removeAnswers(answers.filter((a) => ['focus', 'mood'].includes(a.category)).map((a) => a.id));
      const left = (await repo.getDay('2026-12-20')).answers.map((a) => a.category).sort();
      assertEq(left, ['medication', 'sleep', 'sleep_hours'], 'remaining');
      await db.close();
    },
  },
  {
    name: 'Re-timing moves only the chosen answers to a new check-in',
    run: async () => {
      const [am] = await seed([MORNING]);
      db.configureDb(APP_DB);
      const { answers } = await repo.getDay('2026-12-20');
      const ids = answers.filter((a) => ['focus', 'mood'].includes(a.category)).map((a) => a.id);
      const e = await repo.moveAnswersToNewEntry(ids, new Date('2026-12-19T21:00'));
      assertEq((await repo.getDay('2026-12-19')).answers.map((a) => a.entry_id), [e.id, e.id], 'moved');
      assert((await repo.getDay('2026-12-20')).answers.every((a) => a.entry_id === am), 'daily answers stayed');
      await db.close();
    },
  },
  {
    name: 'A daily answer added later for a past day is saved on that day (time kept in the background)',
    run: async () => {
      await seed([YESTERDAY]);
      db.configureDb(APP_DB);
      setClock(() => new Date('2026-12-20T18:45'));
      const a = await repo.recordDailyAnswer(getUnit('medication'), 8, '2026-12-19');
      assertEq([a.day, a.time.slice(11, 16)], ['2026-12-19', '18:45'], 'day + recorded clock time');
      await db.close();
    },
  },
  // ---------------- screen ----------------
  {
    name: 'Calendar: month grid for Dec 2026, today marked, dots on days with answers',
    run: async () => {
      await seed([YESTERDAY, MORNING]);
      await openCalendar();
      assert($('.cal-title').textContent.includes('2026'), 'month title');
      assertEq($('.cal-cell.today')?.textContent.trim(), '20', 'today');
      assertEq($('.cal-cell.selected')?.textContent.trim(), '20', 'selected');
      assertEq($$('.cal-cell.has-entries').map((c) => c.textContent.trim()), ['19', '20'], 'dots');
    },
  },
  {
    name: 'Day view: Daily tile (Edit only, no times) + one card per time with Edit + Answer again',
    run: async () => {
      await seed([MORNING, AFTERNOON]);
      await openCalendar();
      assert(tile(), 'Daily tile');
      assert(tile().querySelector('[data-action="edit-daily"]'), 'Edit on tile');
      assert(!/\d\d:\d\d/.test(textOf(tile())), `no times in the Daily tile: ${textOf(tile())}`);
      assert(!tile().querySelector('[data-action="answer-again"]'), 'no Answer again on the tile');
      assertEq(cardTimes(), ['08:00', '15:30'], 'repeatable cards');
      assertEq($$('.card:not(.daily-tile) [data-action="edit-entry"]').length, 2, 'Edit on each card');
      assert($('[data-action="answer-again"]'), 'Answer again visible');
      assert(!textOf(cards()[0]).includes('Medication'), 'daily answers not on cards');
    },
  },
  {
    name: 'Collapsed: concerns first ("+ N other"), "No concerns" when none; Show all reveals all',
    run: async () => {
      await seed([MORNING, AFTERNOON]);
      await openCalendar();
      assert(textOf(tile()).includes('Sleep last night') && textOf(tile()).includes('+ 1 other answer'), textOf(tile()));
      assert(textOf(cards()[0]).includes('No concerns · 2 answers'), textOf(cards()[0]));
      assertEq(cards()[1].querySelectorAll('.tl-line.adverse').length, 2, 'afternoon concerns');
      $('.daily-tile [data-action="toggle-card"]').click(); await sleep(150);
      assert(textOf(tile()).includes('Medication time') && textOf(tile()).includes('7 AM'), 'tile expanded');
    },
  },
  {
    name: '‹ › arrows step one day; tapping a date opens it; month arrows change month',
    run: async () => {
      await seed([YESTERDAY, MORNING]);
      await openCalendar();
      await act('day-prev');
      assertEq(cardTimes(), ['09:00'], 'yesterday');
      assert($('.day-nav-title').textContent.includes('Yesterday'), 'heading');
      await act('day-next');
      assertEq(cardTimes(), ['08:00'], 'today');
      $('[data-action="pick-day"][data-day="2026-12-19"]').click(); await sleep(150);
      assertEq(cardTimes(), ['09:00'], 'picked 19th');
      await act('month-prev');
      assert(!$('[data-day="2026-12-19"]') && $('[data-day="2026-11-01"]'), 'November');
    },
  },
  {
    name: 'Edit a card: its answers first, other repeatable next, skipped LAST; no daily questions',
    run: async () => {
      await seed([MORNING, AFTERNOON], [['starting_tasks', '2026-12-20', 'skipped']]);
      await openCalendar();
      $$('[data-action="edit-entry"]')[1].click(); await sleep(200);
      assertEq(calView(), 'edit', 'view');
      assertEq(questionKeys(), ['focus', 'mood', 'appetite', 'physical', 'starting_tasks'], 'questions');
      assert($$('.section-title').pop().textContent.includes('Skipped'), 'skipped heading last');
    },
  },
  {
    name: 'Changing an answer on one card leaves the other card untouched',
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
    name: 'Answering a skipped question while editing a card saves it at that card\'s time',
    run: async () => {
      const [, pm] = await seed([MORNING, AFTERNOON], [['starting_tasks', '2026-12-20', 'skipped']]);
      await openCalendar();
      $$('[data-action="edit-entry"]')[1].click(); await sleep(200);
      await tap('starting_tasks', 4, 200);
      const a = (await liveAnswers()).find((x) => x.category === 'starting_tasks' && x.status === 'answered');
      assertEq([a.entry_id, a.time.slice(11, 16)], [pm, '15:30'], 'saved into the afternoon card');
    },
  },
  {
    name: 'Edit Daily: change medication (corrected, not duplicated); skipped daily questions last',
    run: async () => {
      await seed([MORNING], [['autistic_traits.masking', '2026-12-20', 'skipped']]);
      await openCalendar();
      await act('edit-daily');
      assertEq(calView(), 'edit-daily', 'view');
      assert(isSelected('medication', 7), 'current medication selected');
      assert(!questionKeys().includes('focus'), 'no repeatable questions');
      assertEq(questionKeys().pop(), 'autistic_traits.masking', 'skipped last');
      await tap('medication', 8, 200);
      const med = (await liveAnswers()).filter((a) => a.category === 'medication');
      assertEq(med.map((a) => a.value), [8], 'corrected');
    },
  },
  {
    name: 'Edit Daily: adding a missing daily answer shows it in the tile, not as a new card',
    run: async () => {
      await seed([MORNING]);
      await openCalendar();
      await act('edit-daily');
      await tap('wear_off', 'dip', 200);
      await act('edit-done');
      assert(textOf(tile()).includes('Noticeable dip'), textOf(tile()));
      assertEq(cardTimes(), ['08:00'], 'still one card');
    },
  },
  {
    name: 'Change time of a card moves only its repeatable answers (daily answers stay)',
    run: async () => {
      await seed([MORNING]);
      await openCalendar();
      $('[data-action="edit-entry"]').click(); await sleep(200);
      await act('edit-time');
      await tapValue('tp-day', '2026-12-19'); await tapValue('tp-hour', '21'); await tapValue('tp-min', '15');
      await act('tp-apply', null, 300);
      assertEq(calView(), 'edit', 'back in editor');
      assert($('.screen-header .sub').textContent.includes('21:15'), $('.screen-header .sub').textContent);
      const byCat = Object.fromEntries((await liveAnswers()).map((a) => [a.category, a.day]));
      assertEq(byCat, { medication: '2026-12-20', sleep: '2026-12-20', sleep_hours: '2026-12-20', focus: '2026-12-19', mood: '2026-12-19' }, 'days');
    },
  },
  {
    name: 'Delete a card asks to confirm; removes only its repeatable answers',
    run: async () => {
      await seed([MORNING, AFTERNOON]);
      await openCalendar();
      $$('[data-action="edit-entry"]')[0].click(); await sleep(200);
      await act('edit-delete');
      assertEq(calView(), 'delete', 'confirm view');
      await act('cancel-delete'); await act('edit-done');
      assertEq(cardTimes(), ['08:00', '15:30'], 'still two');
      $$('[data-action="edit-entry"]')[0].click(); await sleep(200);
      await act('edit-delete'); await act('confirm-delete', null, 300);
      assertEq(cardTimes(), ['15:30'], 'morning card gone');
      assert(textOf(tile()).includes('Sleep'), 'daily answers kept');
    },
  },
  {
    name: 'Answer again (today) opens the 5 repeatable questions as a NEW check-in, even within 5 min',
    run: async () => {
      const [am] = await seed([MORNING], [], { keepActive: true });
      await openCalendar('2026-12-20T08:02'); // morning check-in is still "active"
      await act('answer-again', null, 300);
      await waitFor(() => view() === 'round', 'log round');
      assertEq(questionKeys(), ['starting_tasks', 'focus', 'mood', 'physical'], 'questions');
      await tap('focus', 'scattered');
      const f = (await liveAnswers()).find((a) => a.category === 'focus' && a.value === 'scattered');
      assert(f.entry_id !== am, 'separate check-in');
    },
  },
  {
    name: 'Answer again (past day) asks the time first, then saves back-dated answers',
    run: async () => {
      await seed([YESTERDAY]);
      await openCalendar();
      await act('day-prev');
      await act('answer-again');
      assertEq(calView(), 'time', 'time picker first');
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
    name: 'Not captured: skipped last; tapping a daily one opens the Daily editor',
    run: async () => {
      await seed([MORNING], [['appetite', '2026-12-20', 'skipped']]);
      await openCalendar();
      const items = $$('[data-action="answer-missing"]').map((b) => b.textContent.trim());
      assert(items[items.length - 1].startsWith('Appetite') && items[items.length - 1].includes('skipped'), items.join(' | '));
      assert(!items.some((t) => t.startsWith('Medication')), 'answered medication not listed');
      $('[data-action="answer-missing"][data-key="wear_off"]').click(); await sleep(200);
      assertEq(calView(), 'edit-daily', 'daily editor');
    },
  },
  {
    name: 'Log "All done": Daily tile + cards + Answer again; skipped is a small link',
    run: async () => {
      await seed([MORNING, AFTERNOON], [['starting_tasks', '2026-12-20', 'skipped']]);
      await loadApp('', { fresh: false, now: '2026-12-20T16:00' });
      while (view() === 'round') { await act('next'); await settle(); }
      assertEq(view(), 'done', 'done view');
      assert($('.log-screen .daily-tile'), 'Daily tile');
      assertEq($$('.log-screen .card:not(.daily-tile)').length, 2, 'cards');
      assert($('.log-screen [data-action="answer-again"]'), 'Answer again');
      const skippedBtn = $$('[data-action="continue"]').find((b) => b.textContent.includes('skipped'));
      assert(skippedBtn && skippedBtn.classList.contains('link-btn'), 'Answer skipped should be a link');
    },
  },
  {
    name: 'From the Log: Edit on a card / the Daily tile opens the matching Calendar editor',
    run: async () => {
      await seed([MORNING]);
      await loadApp('', { fresh: false, now: '2026-12-20T16:00' });
      while (view() === 'round') { await act('next'); await settle(); }
      $('.log-screen [data-action="edit-entry"]').click();
      await waitFor(() => calView() === 'edit', 'card editor');
      assert($('.screen-header .sub').textContent.includes('08:00'), 'editing the 08:00 card');
      await loadApp('', { fresh: false, now: '2026-12-20T16:05' });
      while (view() === 'round') { await act('next'); await settle(); }
      $('.log-screen [data-action="edit-daily"]').click();
      await waitFor(() => calView() === 'edit-daily', 'daily editor');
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
      await act('edit-daily'); await tap('sleep', 3, 200); await act('edit-done');
      assert(appErrors.length === 0, appErrors.join(' | '));
      assert(!$('.error-box'), $('.error-box')?.textContent);
    },
  },
];
