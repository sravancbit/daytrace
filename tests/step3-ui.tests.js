/* =========================================================================
   step3-ui.tests.js — the Log screen, tapped through like a user would.
   The app runs in test mode (separate database, fixed clock).
   ========================================================================= */

import {
  assert, assertEq, sleep, appErrors, $, $$, loadApp, tap, act, tapValue, settle, isSelected,
  questionKeys, followUpKeys, view, pagerText, screenTitle, liveAnswers, readStore,
} from './helpers.js';

const SCREEN1 = ['medication', 'sleep', 'starting_tasks', 'focus'];
const SCREEN2 = ['mood', 'physical', 'appetite'];

/** Answer the whole first morning screen */
async function answerScreen1() {
  await tap('medication', 7);
  await tap('sleep', 4);
  await tap('sleep_hours', '7');
  await tap('starting_tasks', 3);
  await tap('focus', 'mostly_focused');
  await settle();
}

/** Answer the second morning screen */
async function answerScreen2() {
  await tap('mood', 'good');
  await tap('physical', 'none');
  await tap('appetite', 'normal');
  await settle();
}

export const STEP3_UI_TESTS = [
  {
    name: 'Morning: first screen shows 4 questions (medication, sleep, starting tasks, focus)',
    run: async () => {
      await loadApp();
      assertEq(view(), 'round', 'view');
      assertEq(questionKeys(), SCREEN1, 'questions on screen');
      assertEq(pagerText(), '1 of 2', 'screen counter');
      assert($('[data-action="back"]').disabled, 'Back should be disabled on the first screen');
    },
  },
  {
    name: 'Every question has Skip and Not today buttons',
    run: async () => {
      await loadApp();
      for (const k of SCREEN1) {
        assert($(`[data-action="skip"][data-key="${k}"]`), `${k}: no Skip`);
        assert($(`[data-action="skip-day"][data-key="${k}"]`), `${k}: no Not today`);
      }
    },
  },
  {
    name: 'Medication: hour tiles 6 AM–7 PM (no minutes, no dropdown); other hours on request',
    run: async () => {
      await loadApp();
      const labels = $$('section[data-key="medication"] .tiles:not(.other-hours) .chip').map((b) => b.textContent.trim());
      assertEq(labels, ['6 AM', '7 AM', '8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM', '7 PM'], 'tiles');
      assert(!$('select'), 'there should be no dropdowns');
      assert(!$('section[data-key="medication"] .other-hours'), 'other hours should start hidden');
      await act('toggle-hours', 'medication');
      assertEq($$('section[data-key="medication"] .other-hours .chip').length, 10, 'other hour tiles');
      assert($('section[data-key="medication"] [data-value="%22not_taken%22"]'), '"Not taken today" missing');
    },
  },
  {
    name: 'Sleep hours follow-up appears inline only after sleep is answered',
    run: async () => {
      await loadApp();
      assertEq(followUpKeys(), [], 'no follow-ups yet');
      await tap('sleep', 4);
      assertEq(followUpKeys(), ['sleep_hours'], 'follow-ups');
      assertEq(questionKeys(), SCREEN1, 'still the same screen');
    },
  },
  {
    name: 'Answering every question on a screen moves to the next screen automatically',
    run: async () => {
      await loadApp();
      await answerScreen1();
      assertEq(questionKeys(), SCREEN2, 'second screen');
      assertEq(pagerText(), '2 of 2', 'counter');
    },
  },
  {
    name: 'Answers are saved on the device, grouped into one check-in',
    run: async () => {
      await loadApp();
      await answerScreen1();
      const answers = await liveAnswers();
      const byCat = Object.fromEntries(answers.map((a) => [a.category, a.value]));
      assertEq(byCat, { medication: 7, sleep: 4, sleep_hours: '7', starting_tasks: 3, focus: 'mostly_focused' }, 'saved');
      assertEq(new Set(answers.map((a) => a.entry_id)).size, 1, 'number of entries');
      assert(answers.every((a) => a.day === '2026-12-20' && a.time.startsWith('2026-12-20T10:0')), 'day/time');
    },
  },
  {
    name: 'Back returns to the previous screen with answers still selected; changing one corrects it',
    run: async () => {
      await loadApp();
      await answerScreen1();
      await act('back');
      assertEq(questionKeys(), SCREEN1, 'back on screen 1');
      assert(isSelected('focus', 'mostly_focused'), 'focus answer should be highlighted');
      await tap('focus', 'locked_in');
      await settle();
      const focus = (await liveAnswers()).filter((a) => a.category === 'focus');
      assertEq(focus.map((a) => a.value), ['locked_in'], 'focus answers (corrected, not duplicated)');
    },
  },
  {
    name: 'Tapping a selected answer again removes it',
    run: async () => {
      await loadApp();
      await tap('focus', 'scattered');
      await tap('focus', 'scattered');
      assert(!isSelected('focus', 'scattered'), 'should be unselected');
      assertEq((await liveAnswers()).filter((a) => a.category === 'focus').length, 0, 'saved focus answers');
    },
  },
  {
    name: 'Physical "Mild" asks which symptoms (pick several + Done); "None" does not',
    run: async () => {
      await loadApp();
      await answerScreen1();
      await tap('physical', 'none');
      assert(!followUpKeys().includes('physical_symptoms'), 'None should not ask symptoms');
      await tap('physical', 'mild');
      assert(followUpKeys().includes('physical_symptoms'), 'Mild should ask symptoms');
      await tap('physical_symptoms', 'headache');
      await tap('physical_symptoms', 'dry_mouth');
      const saved = (await liveAnswers()).find((a) => a.category === 'physical_symptoms');
      assertEq(saved.value, ['headache', 'dry_mouth'], 'symptoms saved');
      await tap('mood', 'good');
      await tap('appetite', 'normal');
      await settle();
      assertEq(view(), 'round', 'should wait for Done on symptoms');
      await act('multi-done', 'physical_symptoms');
      await settle();
      assertEq(view(), 'done', 'after Done the round finishes');
    },
  },
  {
    name: 'Skip: question comes back next time, at the END of the list',
    run: async () => {
      await loadApp();
      await act('skip', 'sleep');
      assert($('section[data-key="sleep"] .q-note')?.textContent.includes('Skipped'), 'shows Skipped');
      await loadApp('', { fresh: false, now: '2026-12-20T10:30' });
      assertEq(questionKeys(), ['medication', 'starting_tasks', 'focus', 'mood'], 'screen 1 next time');
      assertEq(pagerText(), '1 of 2', 'counter');
      await act('next'); await settle();
      assertEq(questionKeys(), ['physical', 'appetite', 'sleep'], 'skipped sleep is last');
    },
  },
  {
    name: '"Not today": question is not asked again that day',
    run: async () => {
      await loadApp();
      await act('skip-day', 'sleep');
      await loadApp('', { fresh: false, now: '2026-12-20T11:00' });
      await act('next'); await settle();
      assert(![...questionKeys()].includes('sleep'), `sleep should not appear: ${questionKeys()}`);
      const rec = (await liveAnswers()).find((a) => a.category === 'sleep');
      assertEq(rec.status, 'skipped_day', 'saved status');
    },
  },
  {
    name: 'Next › moves on and records unanswered questions as skipped',
    run: async () => {
      await loadApp();
      await tap('medication', 8);
      await act('next'); await settle();
      assertEq(questionKeys(), SCREEN2, 'moved to screen 2');
      const statuses = Object.fromEntries((await liveAnswers()).map((a) => [a.category, a.status]));
      assertEq(statuses, { medication: 'answered', sleep: 'skipped', starting_tasks: 'skipped', focus: 'skipped' }, 'statuses');
    },
  },
  {
    name: 'All done screen: shows when evening questions start; Answer again asks 5 questions',
    run: async () => {
      await loadApp();
      await answerScreen1();
      await answerScreen2();
      assertEq(view(), 'done', 'view');
      assert($('.done').textContent.includes('3 PM'), `hint should say 3 PM (7 AM + 8 h): "${$('.done').textContent.trim()}"`);
      await act('answer-again'); await settle();
      assertEq(questionKeys(), ['starting_tasks', 'focus', 'mood', 'physical'], 'answer again, screen 1');
      assert($('.mode-note'), 'shows "Answering again"');
    },
  },
  {
    name: 'All done screen has ‹ Back, returning to the last question screen with answers kept',
    run: async () => {
      await loadApp();
      await answerScreen1();
      await answerScreen2();
      assertEq(view(), 'done', 'view');
      await act('back');
      assertEq(view(), 'round', 'back to questions');
      assertEq(questionKeys(), SCREEN2, 'last screen');
      assert(isSelected('mood', 'good'), 'answer still selected');
      await act('back');
      assertEq(questionKeys(), SCREEN1, 'and back again to screen 1');
    },
  },
  {
    name: 'Skip / Not today look like buttons (visible border) and are easy to tap (≥ 36px)',
    run: async () => {
      await loadApp();
      for (const b of $$('.skip-btn')) {
        const cs = getComputedStyle(b);
        assert(parseFloat(cs.borderTopWidth) >= 1 && cs.borderTopStyle !== 'none', `"${b.textContent}" has no border`);
        assert(b.getBoundingClientRect().height >= 36, `"${b.textContent}" is ${b.getBoundingClientRect().height}px tall`);
      }
      assertEq($$('.skip-btn').length, 8, 'two per question on the first screen');
    },
  },
  {
    name: 'Answer again saves NEW readings (timeline), not corrections',
    run: async () => {
      await loadApp();
      await tap('focus', 'scattered');
      await loadApp('', { fresh: false, now: '2026-12-20T15:00' });
      // finish the due questions quickly via Next, then check in again
      while (view() === 'round') { await act('next'); await settle(); }
      await act('answer-again'); await settle();
      await tap('focus', 'locked_in');
      const focus = (await liveAnswers()).filter((a) => a.category === 'focus' && a.status === 'answered');
      assertEq(focus.map((a) => a.value).sort(), ['locked_in', 'scattered'], 'two focus readings');
      assert(focus[0].entry_id !== focus[1].entry_id, 'readings belong to different check-ins');
    },
  },
  {
    name: 'Evening (7 PM): wear-off and the 6 autistic traits appear, traits under one heading',
    run: async () => {
      await loadApp('', { now: '2026-12-20T19:00' });
      await answerScreen1();
      assertEq(questionKeys(), ['mood', 'physical', 'appetite', 'wear_off'], 'screen 2');
      await tap('wear_off', 'smooth');
      assert(followUpKeys().includes('wear_off_time'), 'wear-off time follow-up');
      assertEq($$('section[data-key="wear_off_time"] .tiles:not(.other-hours) .chip').length, 12, 'wear-off tiles 12 PM–11 PM');
      await tap('wear_off_time', 16);
      await answerScreen2();
      assertEq(questionKeys(), ['autistic_traits.sensory', 'autistic_traits.routine', 'autistic_traits.social_energy', 'autistic_traits.masking'], 'screen 3');
      assertEq($$('.group-prompt').length, 1, 'traits heading');
      for (const t of ['sensory', 'routine', 'social_energy', 'masking']) await tap(`autistic_traits.${t}`, 'more');
      await settle();
      assertEq(questionKeys(), ['autistic_traits.repetitive', 'autistic_traits.overload'], 'screen 4');
      const saved = (await liveAnswers()).filter((a) => a.category === 'autistic_traits').map((a) => a.item).sort();
      assertEq(saved, ['masking', 'routine', 'sensory', 'social_energy'], 'traits saved per item');
    },
  },
  {
    name: 'Medication "Not taken today" → no wear-off question in the evening',
    run: async () => {
      await loadApp('', { now: '2026-12-20T19:00' });
      await tap('medication', 'not_taken');
      const seen = [];
      while (view() === 'round') { await act('next'); await settle(); seen.push(...questionKeys()); }
      assert(!seen.includes('wear_off'), `wear_off should not appear: ${seen}`);
      assert(seen.includes('autistic_traits.overload'), 'traits should still be asked');
    },
  },
  {
    name: 'All view: every question on one pane; tapping corrects the latest answer',
    run: async () => {
      await loadApp('', { now: '2026-12-20T19:00' });
      await tap('focus', 'scattered');
      await act('toggle-all');
      assertEq(view(), 'all', 'view');
      assertEq(questionKeys().length, 14, 'questions shown');
      assert(isSelected('focus', 'scattered'), 'latest answer highlighted');
      await tap('focus', 'locked_in');
      const focus = (await liveAnswers()).filter((a) => a.category === 'focus');
      assertEq(focus.map((a) => a.value), ['locked_in'], 'corrected, not duplicated');
      await act('toggle-all');
      assertEq(view(), 'round', 'Close returns to questions');
    },
  },
  {
    name: 'Change time: back-date a check-in to yesterday 9:30 PM (tiles only)',
    run: async () => {
      await loadApp();
      await act('open-time');
      assertEq(view(), 'time', 'view');
      assert(!$('select'), 'no dropdowns in the time picker');
      await tapValue('tp-day', '2026-12-19');
      await tapValue('tp-hour', '21');
      await tapValue('tp-min', '30');
      await act('tp-apply');
      assertEq(screenTitle(), 'Yesterday', 'heading');
      await tap('focus', 'scattered');
      const a = (await liveAnswers()).find((x) => x.category === 'focus');
      assertEq(a.day, '2026-12-19', 'saved day');
      assert(a.time.startsWith('2026-12-19T21:30'), `saved time ${a.time}`);
      const entry = (await readStore('entries')).find((e) => e.id === a.entry_id);
      assertEq(entry.time_overridden, true, 'entry marked as time-overridden');
    },
  },
  {
    name: 'Answers are still there after closing and reopening the app',
    run: async () => {
      await loadApp();
      await tap('focus', 'locked_in');
      await loadApp('', { fresh: false, now: '2026-12-20T10:10' });
      await act('toggle-all');
      assert(isSelected('focus', 'locked_in'), 'answer should still be selected');
    },
  },
  {
    name: 'Fast repeated tapping does not create duplicate answers',
    run: async () => {
      await loadApp();
      const btn = $('button[data-action="answer"][data-key="focus"][data-value="%22scattered%22"]');
      btn.click(); btn.click(); btn.click();
      await sleep(400);
      const focus = (await liveAnswers()).filter((a) => a.category === 'focus');
      assertEq(focus.map((a) => a.value), ['scattered'], 'tap, untap, tap → one answer');
    },
  },
  {
    name: 'Questions fit a phone screen: no sideways scrolling, tiles ≥ 44px tall',
    run: async () => {
      await loadApp();
      const el = $('html');
      assert(el.scrollWidth <= el.clientWidth, `content ${el.scrollWidth}px wider than ${el.clientWidth}px`);
      for (const b of $$('.chip')) {
        const h = b.getBoundingClientRect().height;
        assert(h >= 44, `"${b.textContent.trim()}" is only ${h}px tall`);
      }
    },
  },
  {
    name: 'Whole flow runs without JavaScript errors or "could not save" messages',
    run: async () => {
      await loadApp('', { now: '2026-12-20T19:00' });
      await answerScreen1();
      await answerScreen2();
      for (let i = 0; i < 6 && view() === 'round'; i++) { await act('next'); await settle(); }
      assertEq(view(), 'done', 'reached the end');
      assert(appErrors.length === 0, appErrors.join(' | '));
      assert(!$('.error-box'), $('.error-box')?.textContent);
    },
  },
];
