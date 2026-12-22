/* =========================================================================
   report.tests.js — the medication report (Report tab).

   A made-up fortnight (19 Dec – 1 Jan) with known patterns is used, so
   every trend label and every doctor-sheet line can be checked exactly:
     starting tasks  easy every day                   → Steady – good
     focus           locked in AM, distracted PM      → No significant change
     stimming        more than usual 10 of 12 days    → Steady – concern
     sensory         only 2 days logged ("more")      → Check before leaving out
     overload        none, but a meltdown on 24 Dec   → listed with its date
     wear-off        dip every day, ~4 PM             → Steady – concern
     sleep quality   good, then poor                  → Getting worse
     appetite        reduced 4 days, then normal      → Improving
     25 Dec          medication not taken             → left out of trends
     30 Dec          nothing logged
   No real data: everything runs on the test database.
   ========================================================================= */

import {
  assert, assertEq, sleep, appErrors, frame, $, $$, loadApp, resetAppDb, waitFor, readStore, APP_DB,
} from './helpers.js';
import * as db from '../js/storage/db.js';
import * as repo from '../js/storage/repository.js';
import * as backup from '../js/backup/backup.js';
import { setClock } from '../js/logic/time.js';
import { analyse, trendOf, daysBetween, sectionForNote, questionsInNote } from '../js/report/analysis.js';
import { buildDoctorSheet } from '../js/report/doctor-sheet.js';
import { buildPrompt, parseReply } from '../js/report/ai-prompt.js';
import { REPORT_MEASURES } from '../js/config/report-config.js';
import { createFakeScript, FAKE_PASSWORD } from './fakes/apps-script-fakes.js';

const FROM = '2026-12-19';
const TO = '2027-01-01';
const URL = 'https://script.google.com/macros/s/FAKE/exec';
const NOW = '2027-01-01T19:30';
const ID = '2027-01-01_19-30';

// ---------- the made-up fortnight -----------------------------------------

let seq = 0;
function ans(day, hour, category, value, item = null) {
  seq += 1;
  const hh = String(hour).padStart(2, '0');
  return {
    id: `a-t${seq}`, user_id: 'local-test', entry_id: `e-t${seq}`, day, time: `${day}T${hh}:00:00+05:30`,
    category, item, value, status: 'answered', created_ms: Date.parse(`${day}T${hh}:00`) + seq,
    created_at: `${day}T${hh}:00:00+05:30`, updated_at: `${day}T${hh}:00:00+05:30`, deleted: false, schema_version: 1,
  };
}
function note(day, hour, text) {
  seq += 1;
  const hh = String(hour).padStart(2, '0');
  return { id: `n-t${seq}`, user_id: 'local-test', day, time: `${day}T${hh}:00:00+05:30`, text, deleted: false, created_ms: seq };
}

const NOTE_STIM = 'Stimming a lot more today, rocking while working. Before I rarely did this.';
const NOTE_TASKS = 'Got all my tasks done before noon, felt clear.';
const NOTE_QUESTION = 'Should I take a break on weekends?';
const NOTE_OTHER = 'Went to the beach with family.';

export function fortnight() {
  const days = {};
  const dataDays = daysBetween(FROM, TO).filter((d) => d !== '2026-12-30');
  const onMed = dataDays.filter((d) => d !== '2026-12-25');
  for (const d of daysBetween(FROM, TO)) days[d] = { answers: [], notes: [] };
  const add = (d, ...a) => days[d].answers.push(...a);
  for (const d of dataDays) add(d, ans(d, 9, 'medication', d === '2026-12-25' ? 'not_taken' : 9));
  // The not-taken day gets "opposite" answers that must NOT affect any trend
  add('2026-12-25', ans('2026-12-25', 20, 'autistic_traits', 'less', 'repetitive'), ans('2026-12-25', 8, 'sleep', 5));
  onMed.forEach((d, i) => {
    add(d,
      ans(d, 10, 'starting_tasks', 4), ans(d, 14, 'starting_tasks', 5),
      ans(d, 10, 'focus', 'locked_in'), ans(d, 18, 'focus', 'distracted'),
      ans(d, 11, 'mood', 'neutral'),
      ans(d, 8, 'sleep', i < 6 ? 4 : 2), ans(d, 8, 'sleep_hours', '7'),
      ans(d, 13, 'appetite', i < 4 ? 'reduced' : 'normal'),
      ans(d, 12, 'physical', 'mild'), ans(d, 12, 'physical_symptoms', i < 5 ? ['dry_mouth'] : (i === 5 ? ['headache'] : [])),
      ans(d, 20, 'wear_off', 'dip'), ans(d, 20, 'wear_off_time', i === 3 ? 17 : 16),
      ans(d, 21, 'autistic_traits', i === 2 || i === 7 ? 'usual' : 'more', 'repetitive'),
      ans(d, 21, 'autistic_traits', 'usual', 'routine'),
      ans(d, 21, 'autistic_traits', 'usual', 'social_energy'),
      ans(d, 21, 'autistic_traits', 'usual', 'masking'),
      ans(d, 21, 'autistic_traits', d === '2026-12-24' ? 'meltdown' : 'none', 'overload'),
    );
    if (i < 2) add(d, ans(d, 21, 'autistic_traits', 'more', 'sensory'));
  });
  // A daily answer changed later: only the latest counts
  add('2026-12-19', ans('2026-12-19', 22, 'sleep', 4));
  // A skipped (not answered) record must be ignored
  days['2026-12-20'].answers.push({ ...ans('2026-12-20', 9, 'mood', null), status: 'skipped' });
  days['2026-12-24'].notes.push(note('2026-12-24', 15, NOTE_STIM));
  days['2026-12-25'].notes.push(note('2026-12-25', 15, '   '));
  days['2026-12-27'].notes.push(note('2026-12-27', 12, NOTE_TASKS));
  days['2026-12-28'].notes.push(note('2026-12-28', 16, NOTE_QUESTION));
  days['2026-12-29'].notes.push(note('2026-12-29', 17, NOTE_OTHER));
  return days;
}

const measure = (a, id) => a.measures.find((m) => m.id === id);
const section = (sheet, id) => sheet.sections.find((s) => s.id === id);

const GOOD_REPLY = `Here you go:
**=== HELPED ===**
- I finished all my tasks before noon and felt clear (27 Dec)
=== TRAITS ===
* Before: I rarely stimmed. Now: I rock while working (24 Dec)
=== WEAR_OFF ===
- none
=== PHYSICAL ===
- none
=== ALSO_NOTICED ===
- I went to the beach with family (29 Dec)
=== QUESTIONS ===
- Should I take a break on weekends? (28 Dec)
=== END ===`;

// ---------- app helpers ----------------------------------------------------

async function seedFortnight() {
  db.configureDb(APP_DB);
  setClock(() => new Date(NOW));
  try {
    for (const d of Object.values(fortnight())) {
      for (const a of d.answers) await db.put('answers', a);
      for (const n of d.notes) await db.put('notes', n);
    }
  } finally { await backup.settle(); await db.close(); }
}

async function openReport({ fresh = true, seed = true } = {}) {
  if (fresh) {
    await resetAppDb();
    if (seed) await seedFortnight();
  }
  const win = await loadApp('#report', { now: NOW, fresh: false });
  await waitFor(() => $('.report-screen[data-state]'), 'report screen');
  return win;
}

async function createReport() {
  $('[data-action="report-create"]').click();
  await waitFor(() => $('.doctor-sheet') && $('[data-drive-message]') && !$('[data-drive-message]').textContent.includes('Saving'), 'report created');
}

function typeInto(el, text) {
  el.value = text;
  el.dispatchEvent(new frame.contentWindow.Event('input', { bubbles: true }));
  el.dispatchEvent(new frame.contentWindow.Event('change', { bubbles: true }));
}

async function useFake() {
  const fake = await createFakeScript();
  window.DAYTRACE_FAKE_BACKUP = fake.transport;
  return fake;
}

const sheetText = () => $('.doctor-sheet').textContent.replace(/\s+/g, ' ');

export const REPORT_TESTS = [
  // ---------------- trend rules ----------------
  {
    name: 'Trend rules: steady good / steady concern / improving / getting worse / no change / few days',
    run: async () => {
      const mk = (scores) => scores.map((score) => ({ score, cls: score >= 0.5 ? 'good' : score <= -0.5 ? 'concern' : 'neutral' }));
      assertEq(trendOf(mk([1, 1, 1, 1, 1, 0])), 'steady_good', 'mostly good');
      assertEq(trendOf(mk([-1, -1, -1, -1])), 'steady_concern', 'all concern');
      assertEq(trendOf(mk([-1, -1, 1, 1])), 'improving', 'bad then good');
      assertEq(trendOf(mk([1, 1, -1, -1])), 'worsening', 'good then bad');
      assertEq(trendOf(mk([0, 1, -1, 0, 1, -1])), 'no_change', 'mixed');
      assertEq(trendOf(mk([0, 0, 0.5, 0.5])), 'improving', 'a change of exactly 0.5 counts');
      assertEq(trendOf(mk([0, 0, 0.4, 0.4])), 'no_change', 'a change below 0.5 does not');
      assertEq(trendOf(mk([-1, -1, -1])), 'few_days', 'fewer than 4 days');
      assertEq(trendOf([]), 'no_data', 'nothing');
    },
  },
  {
    name: 'Fortnight: each question gets the expected trend label and counts',
    run: async () => {
      const a = analyse({ from: FROM, to: TO, days: fortnight() });
      const labels = Object.fromEntries(a.measures.map((m) => [m.id, m.trend]));
      assertEq(labels, {
        starting_tasks: 'steady_good', focus: 'no_change', mood: 'no_change',
        repetitive: 'steady_concern', sensory: 'few_days', routine: 'no_change', social_energy: 'no_change',
        masking: 'no_change', overload: 'no_change', wear_off: 'steady_concern',
        sleep: 'worsening', sleep_hours: 'steady_good', appetite: 'improving', physical: 'no_change',
      }, 'trend labels');
      const stim = measure(a, 'repetitive');
      assertEq([stim.n, stim.concernDays], [12, 10], 'stimming: 10 of 12 days');
      assertEq(measure(a, 'starting_tasks').perDay[0].count, 2, 'both answers of a day counted');
      assertEq(measure(a, 'sleep').perDay[0].values, ['4 Good'], 'a changed daily answer: latest only');
      assertEq(measure(a, 'overload').pronounced, [{ day: '2026-12-24', label: 'Meltdown' }], 'meltdown kept with its date');
      assertEq(a.checkList, ['sensory'], 'few days but pronounced → check list');
      assertEq([a.wearOffTime.typicalHour, a.wearOffTime.earliest, a.wearOffTime.latest], [16, 16, 17], 'wear-off time');
      assertEq(a.symptoms.map((s) => [s.id, s.days]), [['dry_mouth', 5], ['headache', 1]], 'symptom days');
    },
  },
  {
    name: 'Days without medication are left out of the trends but still counted as logged',
    run: async () => {
      const a = analyse({ from: FROM, to: TO, days: fortnight() });
      assertEq(a.excludedDays, ['2026-12-25'], 'excluded');
      assert(!measure(a, 'repetitive').perDay.some((d) => d.day === '2026-12-25'), 'stimming on 25 Dec not used');
      assertEq([a.period.loggedDays, a.period.dayList.length], [13, 14], '13 of 14 days logged (30 Dec empty)');
      assertEq(a.medication.notTakenDays, ['2026-12-25'], 'listed');
      const blank = a.completeness.find((c) => c.day === '2026-12-30');
      assertEq([blank.answers, blank.notes], [0, 0], '30 Dec empty');
    },
  },
  {
    name: 'Notes: routed to sections by keyword; questions found; empty notes ignored',
    run: async () => {
      assertEq(sectionForNote(NOTE_STIM), 'traits', 'stimming note');
      assertEq(sectionForNote(NOTE_TASKS), 'helped', 'tasks note');
      assertEq(sectionForNote(NOTE_OTHER), null, 'unrelated note');
      assertEq(questionsInNote('Slept badly. Should I take it earlier? Ask doctor about dose timing'), ['Should I take it earlier?', 'Ask doctor about dose timing'], 'questions');
      const a = analyse({ from: FROM, to: TO, days: fortnight() });
      assertEq(a.notes.length, 4, 'blank note dropped');
      assertEq(a.noteQuestions.map((q) => q.text), [NOTE_QUESTION], 'question from notes');
    },
  },

  // ---------------- doctor sheet ----------------
  {
    name: 'Doctor sheet: owner\'s order, helped first, stimming first in traits, wear-off on its own, then physical',
    run: async () => {
      const sheet = buildDoctorSheet(analyse({ from: FROM, to: TO, days: fortnight() }), { questions: ['My first question?'] });
      assertEq(sheet.sections.map((s) => s.id), ['helped', 'traits', 'wear_off', 'physical'], 'order');
      assertEq(section(sheet, 'helped').bullets, [
        'Starting tasks: easy on 12 of 12 days, steady throughout',
        'No significant change: Focus, Mood',
      ], 'helped');
      assertEq(section(sheet, 'traits').bullets, [
        'Repetitive thoughts / stimming: more than usual on 10 of 12 days, steady throughout',
        'Overload – Meltdown: 24 Dec',
        'No significant change: Need for routine / transitions, Social energy, Masking effort, Overload',
      ], 'traits');
      assertEq(section(sheet, 'wear_off').bullets, [
        'Wear-off: a dip or crash on 12 of 12 days, steady throughout',
        'Usually wears off around 4 PM (between 4 PM and 5 PM)',
      ], 'wear-off');
      assertEq(section(sheet, 'physical').bullets, [
        'Sleep quality: getting worse (poor on 0 of 6 days at first, 6 of 6 days lately)',
        'Sleep hours: 7 hours or more on 12 of 12 days, steady throughout',
        'Appetite: improving (reduced or skipped meals on 4 of 6 days at first, 0 of 6 days lately)',
        'Symptoms on 2+ days: dry mouth (5 days)',
        'No significant change: Physical / sensory effects',
      ], 'physical (concerns first)');
      assertEq(sheet.period, '19 Dec – 1 Jan · 13 of 14 days logged', 'header: dates and days only');
      assertEq(sheet.questions, ['My first question?', NOTE_QUESTION], 'own questions first, then from notes');
    },
  },
  {
    name: 'Doctor sheet: no medication details anywhere (owner: too private)',
    run: async () => {
      const sheet = buildDoctorSheet(analyse({ from: FROM, to: TO, days: fortnight() }));
      const text = JSON.stringify(sheet);
      assert(!/medication|not taken|9 AM|dose/i.test(text), `found medication detail: ${text.match(/medication|not taken|9 AM|dose/i)}`);
    },
  },
  {
    name: 'Few days: not on the sheet until the owner ticks it; then shown with "only N days logged"',
    run: async () => {
      const a = analyse({ from: FROM, to: TO, days: fortnight() });
      assert(!JSON.stringify(buildDoctorSheet(a)).includes('Sensory'), 'not shown by default');
      const sheet = buildDoctorSheet(a, { include: ['sensory'] });
      assertEq(section(sheet, 'traits').bullets[1], 'Sensory sensitivity: more than usual on 2 (only 2 days logged)', 'shown when ticked, after stimming');
    },
  },
  {
    name: 'Doctor sheet without AI: notes quoted under the section they relate to, the rest under "Also noticed"',
    run: async () => {
      const sheet = buildDoctorSheet(analyse({ from: FROM, to: TO, days: fortnight() }));
      assertEq(section(sheet, 'traits').noteBullets, [`24 Dec: “${NOTE_STIM}”`], 'stimming note in traits');
      assertEq(section(sheet, 'helped').noteBullets, [`27 Dec: “${NOTE_TASKS}”`], 'tasks note in helped');
      assertEq(sheet.also, [`28 Dec: “${NOTE_QUESTION}”`, `29 Dec: “${NOTE_OTHER}”`], 'others');
    },
  },
  {
    name: 'Doctor sheet with AI reply: note bullets come from the reply, numbers stay the app\'s',
    run: async () => {
      const a = analyse({ from: FROM, to: TO, days: fortnight() });
      const plain = buildDoctorSheet(a);
      const sheet = buildDoctorSheet(a, { ai: parseReply(GOOD_REPLY), questions: ['Should I take a break on weekends? (28 Dec)'] });
      assertEq(section(sheet, 'traits').noteBullets, ['Before: I rarely stimmed. Now: I rock while working (24 Dec)'], 'AI bullet');
      assertEq(section(sheet, 'wear_off').noteBullets, [], '"none" dropped');
      assertEq(sheet.sections.map((s) => s.bullets), plain.sections.map((s) => s.bullets), 'computed bullets unchanged');
      assertEq(sheet.questions, ['Should I take a break on weekends? (28 Dec)'], 'duplicate question not repeated');
      assert(sheet.usedAi, 'marked as AI');
    },
  },

  // ---------------- AI copy/paste ----------------
  {
    name: 'AI request: has the notes, findings, own questions and reply format; no ids or medication times',
    run: async () => {
      const a = analyse({ from: FROM, to: TO, days: fortnight() });
      const sheet = buildDoctorSheet(a);
      const p = buildPrompt(a, sheet, ['My first question?']);
      for (const s of [NOTE_STIM, NOTE_TASKS, '[24 Dec, 15:00]', 'My first question?', '=== HELPED ===', '=== END ===',
        'Repetitive thoughts / stimming: more than usual on 10 of 12 days']) assert(p.includes(s), `missing: ${s}`);
      for (const s of ['local-test', 'a-t', 'n-t', '9 AM', 'not_taken', 'Not taken']) assert(!p.includes(s), `should not include: ${s}`);
    },
  },
  {
    name: 'AI reply: tolerant of bold, "*" bullets and extra text; refuses missing sections or a cut-off reply',
    run: async () => {
      const r = parseReply('```\n' + GOOD_REPLY + '\n```');
      assertEq(r.helped, ['I finished all my tasks before noon and felt clear (27 Dec)'], 'helped');
      assertEq(r.questions, ['Should I take a break on weekends? (28 Dec)'], 'questions');
      const fails = (text, part) => {
        try { parseReply(text); } catch (e) { assert(e.message.includes(part), `"${e.message}" should mention ${part}`); return; }
        throw new Error(`accepted a bad reply (${part})`);
      };
      fails(GOOD_REPLY.replace(/=== PHYSICAL ===\n- none\n/, ''), 'PHYSICAL');
      fails(GOOD_REPLY.replace('=== END ===', ''), 'cut off');
      fails('Sure! Here is a summary of your notes.', 'does not look like');
    },
  },

  // ---------------- the Report tab ----------------
  {
    name: 'Report tab: one tap creates the doctor sheet for the whole logged period',
    run: async () => {
      await openReport();
      assertEq([$('[data-field="from"]').value, $('[data-field="to"]').value], [FROM, TO], 'period defaults: first logged day → today');
      await createReport();
      assertEq($$('.doctor-sheet h3').map((h) => h.textContent.trim()), [
        '1. What helped', '2. Stimming and autistic traits', '3. When it wears off', '4. Physical effects',
        '5. Also noticed', '6. My questions'], 'sections');
      assert($('.doctor-sheet .rs-head').textContent.includes('19 Dec – 1 Jan · 13 of 14 days logged'), 'header');
      assert(sheetText().includes('more than usual on 10 of 12 days'), 'stimming line');
      assert($('[data-drive-message]').textContent.includes('backup is not turned on'), 'explains Drive copy needs backup');
      const meta = await readStore('meta');
      assert(meta.some((m) => m.key === `setting:report_snapshot:${ID}` && m.value.measures.length === REPORT_MEASURES.length), 'baseline snapshot saved');
      assertEq(appErrors, [], 'no JS errors');
    },
  },
  {
    name: 'My analysis: a strip per question (one cell per day), check list with a tick that adds it to the doctor sheet',
    run: async () => {
      await openReport();
      await createReport();
      $('[data-action="report-view"][data-view="analysis"]').click();
      await waitFor(() => $('.analysis-sheet'), 'analysis');
      const rows = $$('.analysis-sheet > section:not(.rs-check) .rs-measure');
      assertEq(rows.length, REPORT_MEASURES.length, 'one row per question');
      assert(rows.every((r) => r.querySelectorAll('.cell').length === 14), 'one cell per day');
      assert($('.rs-measure[data-measure="repetitive"] .cell.off'), 'not-taken day shown hatched');
      const check = $('.rs-check input[data-id="sensory"]');
      assert(check, 'sensory in "Check before leaving out"');
      check.checked = true;
      check.dispatchEvent(new frame.contentWindow.Event('change', { bubbles: true }));
      await sleep(200);
      $('[data-action="report-view"][data-view="doctor"]').click();
      await waitFor(() => $('.doctor-sheet'), 'doctor sheet');
      assert(sheetText().includes('Sensory sensitivity: more than usual on 2 (only 2 days logged)'), 'ticked item on the sheet');
      // The tick is remembered when the tab is opened again
      await openReport({ fresh: false });
      await waitFor(() => $('.doctor-sheet'), 'reopened');
      assert(sheetText().includes('Sensory sensitivity'), 'tick kept');
    },
  },
  {
    name: 'My questions: typed once, shown first under "My questions", kept for next time',
    run: async () => {
      await openReport();
      await createReport();
      typeInto($('[data-field="questions"]'), 'First question?\n\nSecond question?');
      await waitFor(() => sheetText().includes('Second question?'), 'questions on the sheet');
      assertEq($$('[data-section="questions"] li').map((l) => l.textContent), ['First question?', 'Second question?', NOTE_QUESTION], 'order');
      await openReport({ fresh: false });
      await waitFor(() => $('.doctor-sheet'), 'reopened');
      assertEq($('[data-field="questions"]').value, 'First question?\n\nSecond question?', 'kept');
    },
  },
  {
    name: 'AI copy/paste in the app: request shown, a bad reply refused, a good reply merged and kept',
    run: async () => {
      await openReport();
      await createReport();
      $('[data-action="report-copy"]').click();
      const box = await waitFor(() => $('.report-prompt'), 'request text');
      assert(box.value.includes(NOTE_STIM), 'request has the notes');
      typeInto($('[data-field="reply"]'), 'Sorry, I cannot help with that.');
      $('[data-action="report-use-reply"]').click();
      await waitFor(() => $('[data-ai-message]'), 'error');
      assert($('[data-ai-message]').textContent.includes('does not look like'), $('[data-ai-message]').textContent);
      assert(sheetText().includes(`“${NOTE_STIM}”`), 'still the plain notes');
      typeInto($('[data-field="reply"]'), GOOD_REPLY);
      $('[data-action="report-use-reply"]').click();
      await waitFor(() => sheetText().includes('Before: I rarely stimmed'), 'AI bullet on the sheet');
      assert(!sheetText().includes(`“${NOTE_STIM}”`), 'plain quote replaced');
      await openReport({ fresh: false });
      await waitFor(() => $('.doctor-sheet'), 'reopened');
      assert(sheetText().includes('Before: I rarely stimmed'), 'AI reply kept after reopening');
      $('[data-action="report-remove-reply"]').click();
      await waitFor(() => sheetText().includes(`“${NOTE_STIM}”`), 'back to plain notes');
    },
  },
  {
    name: 'Drive: report files land in daytrace/reports/ (sheet, analysis, data, AI reply)',
    run: async () => {
      const fake = await useFake();
      await resetAppDb();
      await seedFortnight();
      db.configureDb(APP_DB);
      try { await backup.connect(URL, FAKE_PASSWORD); await backup.settle(); } finally { await db.close(); }
      await openReport({ fresh: false });
      await createReport();
      assert($('[data-drive-message]').textContent.includes('Saved to Drive'), $('[data-drive-message]').textContent);
      const reports = () => fake.env.paths().filter((p) => p.startsWith('daytrace/reports/') && !p.endsWith('/')).sort();
      assertEq(reports(), [
        `daytrace/reports/${ID}_doctor-sheet.html`, `daytrace/reports/${ID}_my-analysis.html`, `daytrace/reports/${ID}_report-data.json`,
      ], 'files');
      const html = fake.env.file(`daytrace/reports/${ID}_doctor-sheet.html`).content;
      assert(html.startsWith('<!DOCTYPE html>') && html.includes('<style>') && html.includes('What helped'), 'standalone page');
      typeInto($('[data-field="reply"]'), GOOD_REPLY);
      $('[data-action="report-use-reply"]').click();
      await waitFor(() => reports().length === 4, 'AI reply saved too', 5000);
      assert(fake.env.file(`daytrace/reports/${ID}_doctor-sheet.html`).content.includes('Before: I rarely stimmed'), 'sheet file updated, not duplicated');
    },
  },
  {
    name: 'Script: report file names are checked (nothing written outside reports/)',
    run: async () => {
      const fake = await createFakeScript();
      const send = (name) => fake.call({ password: FAKE_PASSWORD, action: 'report', name, content: 'x' });
      for (const bad of ['../evil.html', 'evil.html', `${ID}_doctor-sheet.exe`, `${ID}_../x.html`, '']) {
        assert(!send(bad).ok, `accepted ${bad}`);
      }
      assert(send(`${ID}_doctor-sheet.html`).ok, 'good name');
      assertEq(fake.env.paths().filter((p) => !p.endsWith('/')), [`daytrace/reports/${ID}_doctor-sheet.html`], 'only the good file');
    },
  },
  {
    name: 'Print / Save PDF opens the print sheet; print hides tabs and buttons',
    run: async () => {
      const win = await openReport();
      await createReport();
      let printed = 0;
      win.print = () => { printed += 1; };
      $('[data-action="report-print"]').click();
      assertEq(printed, 1, 'print called');
      const css = await (await fetch('../css/styles.css', { cache: 'no-store' })).text();
      assert(/@media print[\s\S]*\.no-print, \.tabbar \{ display: none/.test(css), 'print rule');
    },
  },
  {
    name: 'Empty app: Report still works (no data → "Not enough logged yet"), four tabs fit on a phone',
    run: async () => {
      await openReport({ seed: false });
      assertEq($('[data-field="from"]').value, '2027-01-01', 'today when nothing logged');
      await createReport();
      assert(sheetText().includes('Not enough logged yet'), sheetText());
      const tabs = $$('.tab');
      assertEq(tabs.map((t) => t.dataset.route), ['log', 'calendar', 'report', 'settings'], 'tabs');
      assert(tabs.every((t) => t.getBoundingClientRect().width >= 70), 'tabs wide enough to tap');
      assertEq(appErrors, [], 'no JS errors');
    },
  },
];
