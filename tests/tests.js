/* =========================================================================
   tests.js — automated checks for DayTrace.

   This file holds the Step 2 tests (skeleton, layout, config) and the
   runner. Later steps have their own files (step3-*.tests.js), imported
   below. Each test is { name, run }: run() throws an Error if something
   is wrong.
   ========================================================================= */

import { CATEGORIES } from '../js/config/categories.js';
import { APP_CONFIG } from '../js/config/app-config.js';
import {
  frame, sleep, assert, appErrors, doc, screenTitle, activeTabs, loadApp, clickTab, fetchOk,
} from './helpers.js';
import { STEP3_LOGIC_TESTS } from './step3-logic.tests.js';
import { STEP3_STORAGE_TESTS } from './step3-storage.tests.js';
import { STEP3_UI_TESTS } from './step3-ui.tests.js';
import { STEP6_TESTS } from './step6-calendar.tests.js';
import { STEP3B_TESTS } from './step3b-voice.tests.js';
import { STEP3C_TESTS } from './step3c-backup.tests.js';
import { REPORT_TESTS } from './report.tests.js';

// ---------- Step 2 tests --------------------------------------------------

const STEP2_TESTS = [
  // --- Loading & navigation ---
  {
    name: 'App opens straight onto the Log screen ("Today"), no start screen',
    run: async () => {
      await loadApp();
      assert(screenTitle() === 'Today', `title was "${screenTitle()}"`);
      assert(activeTabs().join() === 'log', `active tabs: ${activeTabs()}`);
    },
  },
  {
    name: 'Log screen shows today\'s date',
    run: async () => {
      await loadApp();
      // Test mode fixes the clock at 20 Dec 2026, 10:00
      const sub = doc().querySelector('.screen-header .sub')?.textContent || '';
      assert(sub.includes('20') && sub.includes('10:00'), `header "${sub}" should show 20 Dec and 10:00`);
    },
  },
  {
    name: 'No JavaScript errors on load',
    run: async () => {
      await loadApp();
      await sleep(300);
      assert(appErrors.length === 0, appErrors.join(' | '));
    },
  },
  {
    name: 'Startup completes: "Loading…" replaced, no error box shown',
    run: async () => {
      await loadApp();
      await sleep(300);
      assert(doc().body.hasAttribute('data-app-started'), 'startup marker missing');
      assert(!doc().getElementById('boot-error'), `error box: ${doc().getElementById('boot-error')?.textContent}`);
      assert(!doc().querySelector('#screen').textContent.includes('Loading DayTrace'), 'still showing Loading…');
    },
  },
  {
    name: 'Device check page (check.html) loads and runs',
    run: async () => {
      const html = await (await fetchOk('../check.html')).text();
      assert(html.includes('device check'), 'check.html content unexpected');
    },
  },
  {
    name: 'Deep link #calendar opens Calendar',
    run: async () => {
      await loadApp('#calendar');
      assert(screenTitle() === 'Calendar', `title was "${screenTitle()}"`);
      assert(activeTabs().join() === 'calendar', `active tabs: ${activeTabs()}`);
    },
  },
  {
    name: 'Deep link #settings opens Settings',
    run: async () => {
      await loadApp('#settings');
      assert(screenTitle() === 'Settings', `title was "${screenTitle()}"`);
    },
  },
  {
    name: 'Unknown address (#nonsense) falls back to Log',
    run: async () => {
      await loadApp('#nonsense');
      assert(screenTitle() === 'Today', `title was "${screenTitle()}"`);
      assert(activeTabs().join() === 'log', `active tabs: ${activeTabs()}`);
    },
  },
  {
    name: 'Tapping each tab shows its screen; exactly one tab is highlighted',
    run: async () => {
      await loadApp();
      const expected = { calendar: 'Calendar', report: 'Report', settings: 'Settings', log: 'Today' };
      for (const [route, title] of Object.entries(expected)) {
        await clickTab(route);
        assert(screenTitle() === title, `after tapping ${route}, title was "${screenTitle()}"`);
        assert(activeTabs().join() === route, `after tapping ${route}, active: ${activeTabs()}`);
      }
    },
  },
  {
    name: 'Back button returns to the previous screen',
    run: async () => {
      const win = await loadApp('#log');
      await clickTab('calendar');
      await clickTab('settings');
      win.history.back();
      await sleep(250);
      assert(screenTitle() === 'Calendar', `after back, title was "${screenTitle()}"`);
    },
  },
  {
    name: 'Rapid tab switching ends on the last tab tapped',
    run: async () => {
      await loadApp();
      for (const r of ['calendar', 'settings', 'log', 'settings', 'calendar']) {
        doc().querySelector(`.tab[data-route="${r}"]`).click();
      }
      await sleep(250);
      assert(screenTitle() === 'Calendar', `ended on "${screenTitle()}"`);
      assert(doc().querySelectorAll('#screen h1').length === 1, 'screen content duplicated');
    },
  },

  // --- Mobile layout (iframe is 390×844, an iPhone 14/15 size) ---
  {
    name: 'No sideways scrolling on a phone-width screen',
    run: async () => {
      await loadApp();
      const el = doc().documentElement;
      assert(el.scrollWidth <= el.clientWidth, `content ${el.scrollWidth}px wider than screen ${el.clientWidth}px`);
    },
  },
  {
    name: 'Tab bar is pinned to the bottom and fully visible',
    run: async () => {
      await loadApp();
      const bar = doc().querySelector('.tabbar').getBoundingClientRect();
      const h = frame.contentWindow.innerHeight;
      assert(Math.abs(bar.bottom - h) <= 1, `tab bar bottom ${bar.bottom} vs screen ${h}`);
      assert(getComputedStyle(doc().querySelector('.tabbar')).position === 'fixed', 'tab bar not fixed');
    },
  },
  {
    name: 'Tab buttons are large enough to tap (≥ 44px, Apple guideline)',
    run: async () => {
      await loadApp();
      for (const tab of doc().querySelectorAll('.tab')) {
        const r = tab.getBoundingClientRect();
        assert(r.height >= 44 && r.width >= 44, `${tab.dataset.route} tab is ${r.width}×${r.height}`);
      }
    },
  },
  {
    name: 'On a wide (desktop) screen the tabs stay within the centred content column',
    run: async () => {
      frame.style.width = '1400px';
      try {
        await loadApp();
        await sleep(100);
        const col = doc().querySelector('#screen').getBoundingClientRect();
        for (const tab of doc().querySelectorAll('.tab')) {
          const r = tab.getBoundingClientRect();
          assert(r.left >= col.left - 1 && r.right <= col.right + 1,
            `${tab.dataset.route} tab at ${Math.round(r.left)}–${Math.round(r.right)}px, column ${Math.round(col.left)}–${Math.round(col.right)}px`);
        }
      } finally {
        frame.style.width = '';
      }
    },
  },
  {
    name: 'Screen content is not hidden behind the tab bar',
    run: async () => {
      await loadApp();
      const pad = parseFloat(getComputedStyle(doc().querySelector('#screen')).paddingBottom);
      const barH = doc().querySelector('.tabbar').getBoundingClientRect().height;
      assert(pad >= barH, `bottom padding ${pad}px < tab bar height ${barH}px`);
    },
  },
  {
    name: 'Text is at least 16px (prevents iPhone auto-zoom, readable)',
    run: async () => {
      await loadApp();
      const size = parseFloat(getComputedStyle(doc().body).fontSize);
      assert(size >= 16, `body font size ${size}px`);
    },
  },

  // --- Home-screen app (manifest, icons) ---
  {
    name: 'Manifest is valid and names the app DayTrace, full-screen',
    run: async () => {
      const m = await (await fetchOk('../manifest.json')).json();
      assert(m.name === 'DayTrace', `name: ${m.name}`);
      assert(m.display === 'standalone', `display: ${m.display}`);
      assert(m.start_url && m.icons?.length >= 2, 'missing start_url or icons');
    },
  },
  {
    name: 'All icons exist with the sizes they claim',
    run: async () => {
      const m = await (await fetchOk('../manifest.json')).json();
      const icons = [...m.icons.map((i) => ({ src: i.src, size: i.sizes })), { src: 'icons/icon-180.png', size: '180x180' }];
      for (const icon of icons) {
        // Read width/height straight from the PNG header (bytes 16–23)
        const bytes = new DataView(await (await fetchOk('../' + icon.src)).arrayBuffer());
        assert(bytes.getUint32(0) === 0x89504e47, `${icon.src} is not a PNG`);
        const w = bytes.getUint32(16), h = bytes.getUint32(20);
        assert(`${w}x${h}` === icon.size, `${icon.src} is ${w}x${h}, expected ${icon.size}`);
      }
    },
  },
  {
    name: 'iPhone home-screen tags present (icon, full-screen, title)',
    run: async () => {
      await loadApp();
      const d = doc();
      assert(d.querySelector('link[rel="apple-touch-icon"]'), 'apple-touch-icon missing');
      assert(d.querySelector('meta[name="apple-mobile-web-app-capable"][content="yes"]'), 'apple-mobile-web-app-capable missing');
      assert(d.querySelector('meta[name="apple-mobile-web-app-title"]')?.content === 'DayTrace', 'app title meta missing');
      assert(/viewport-fit=cover/.test(d.querySelector('meta[name="viewport"]').content), 'viewport-fit=cover missing');
    },
  },
  {
    name: 'Every file the page uses loads (exact-case paths, as GitHub Pages requires)',
    run: async () => {
      const files = ['../index.html', '../css/styles.css', '../js/boot-check.js', '../js/app.js', '../js/config/categories.js',
        '../js/config/app-config.js', '../js/screens/log-screen.js', '../js/screens/calendar-screen.js',
        '../js/screens/settings-screen.js', '../js/storage/db.js', '../js/storage/repository.js',
        '../js/logic/time.js', '../js/logic/questions.js', '../js/ui/question-view.js', '../js/ui/time-picker.js',
        '../js/logic/day-view.js', '../js/ui/timeline-view.js', '../js/navigation.js',
        '../js/speech/voice-recorder.js', '../js/ui/note-view.js', '../js/ui/audio-player.js', '../check.html',
        '../js/backup/backup.js', '../js/backup/apps-script-provider.js', '../js/backup/rows.js', '../js/backup/password.js',
        '../apps-script/Code.gs', '../apps-script/SETUP.md',
        '../js/config/report-config.js', '../js/report/analysis.js', '../js/report/doctor-sheet.js', '../js/report/ai-prompt.js',
        '../js/report/report-data.js', '../js/ui/report-view.js', '../js/screens/report-screen.js',
        '../manifest.json', '../icons/icon-180.png'];
      for (const f of files) await fetchOk(f);
    },
  },
  {
    name: 'Privacy: the page makes no requests to other websites',
    run: async () => {
      await loadApp();
      await sleep(300);
      const external = frame.contentWindow.performance.getEntriesByType('resource')
        .map((e) => e.name).filter((u) => new URL(u).origin !== location.origin);
      assert(external.length === 0, `external: ${external.join(', ')}`);
    },
  },
  {
    name: 'Secure connection (HTTPS or localhost), needed for the microphone later',
    run: async () => {
      assert(window.isSecureContext, `not a secure context: ${location.origin}`);
    },
  },

  // --- Categories config (the data definitions everything depends on) ---
  {
    name: 'All 9 approved categories present, in the agreed order',
    run: async () => {
      const ids = CATEGORIES.map((c) => c.id).join();
      const expected = 'medication,sleep,starting_tasks,focus,mood,physical,appetite,wear_off,autistic_traits';
      assert(ids === expected, `got ${ids}`);
    },
  },
  {
    name: 'Every category has a label, question, valid type and valid timing',
    run: async () => {
      const types = ['single', 'multi', 'hour', 'group'];
      const whens = ['morning', 'anytime', 'evening'];
      for (const c of CATEGORIES) {
        assert(c.label && c.question, `${c.id}: missing label/question`);
        assert(types.includes(c.type), `${c.id}: bad type ${c.type}`);
        assert(whens.includes(c.when), `${c.id}: bad when ${c.when}`);
      }
    },
  },
  {
    name: 'No duplicate ids anywhere (would corrupt saved data)',
    run: async () => {
      const seen = new Set();
      const check = (scope, list) => {
        const ids = list.map((o) => String(o.id));
        const dup = ids.find((id, i) => ids.indexOf(id) !== i);
        assert(!dup, `duplicate id "${dup}" in ${scope}`);
      };
      check('categories', CATEGORIES);
      for (const c of CATEGORIES) {
        if (c.options) check(c.id, c.options);
        if (c.followUp?.options) check(c.followUp.id, c.followUp.options);
        if (c.items) {
          check(`${c.id} items`, c.items);
          c.items.forEach((it) => check(`${c.id}.${it.id}`, it.options));
        }
        // follow-up ids must not clash with category ids
        if (c.followUp) { assert(!seen.has(c.followUp.id), `followUp id clash ${c.followUp.id}`); seen.add(c.followUp.id); }
      }
      CATEGORIES.forEach((c) => assert(!seen.has(c.id), `category id ${c.id} clashes with a follow-up id`));
    },
  },
  {
    name: 'Choice questions all have options with labels',
    run: async () => {
      const all = [];
      for (const c of CATEGORIES) {
        if (c.type === 'single' || c.type === 'multi') all.push([c.id, c.options]);
        if (c.followUp && c.followUp.type !== 'hour') all.push([c.followUp.id, c.followUp.options]);
        c.items?.forEach((it) => all.push([`${c.id}.${it.id}`, it.options]));
      }
      for (const [id, opts] of all) {
        assert(Array.isArray(opts) && opts.length >= 2, `${id}: fewer than 2 options`);
        opts.forEach((o) => assert(o.label, `${id}: option ${o.id} has no label`));
      }
    },
  },
  {
    name: 'Spec match: approved values for key categories',
    run: async () => {
      const get = (id) => CATEGORIES.find((c) => c.id === id);
      assert(get('mood').options.length === 8, 'mood should have 8 options');
      assert(get('physical').followUp.options.length === 13, 'physical should have 13 symptom tags');
      assert(get('autistic_traits').items.length === 6, 'autistic traits should have 6 items');
      assert(get('starting_tasks').options.map((o) => o.id).join() === '1,2,3,4,5', 'starting tasks 1–5');
      assert(get('medication').options.some((o) => o.id === 'not_taken'), 'medication needs "Not taken today" option');
      assert(get('wear_off').when === 'evening' && get('autistic_traits').when === 'evening', 'wear-off/traits must be evening');
      assert(get('medication').when === 'morning' && get('sleep').when === 'morning', 'medication/sleep must be morning');
    },
  },
  {
    name: 'Spec match: medication hours 6 AM–7 PM, 5-minute grouping',
    run: async () => {
      assert(APP_CONFIG.medicationHours.first === 6 && APP_CONFIG.medicationHours.last === 19, 'hours not 6–19');
      assert(APP_CONFIG.entryGroupingMinutes === 5, 'grouping not 5 min');
    },
  },
];

// ---------- runner --------------------------------------------------------

// ?grep=text runs only tests whose name contains it (case-insensitive), e.g. /tests/?grep=[report]
const GREP = (new URLSearchParams(location.search).get('grep') || '').toLowerCase();

const ALL_TESTS = [
  ...STEP2_TESTS.map((t) => ({ ...t, name: `[2] ${t.name}` })),
  ...STEP3_LOGIC_TESTS.map((t) => ({ ...t, name: `[3a logic] ${t.name}` })),
  ...STEP3_STORAGE_TESTS.map((t) => ({ ...t, name: `[3a data] ${t.name}` })),
  ...STEP3_UI_TESTS.map((t) => ({ ...t, name: `[3a screen] ${t.name}` })),
  ...STEP6_TESTS.map((t) => ({ ...t, name: `[6 calendar] ${t.name}` })),
  ...STEP3B_TESTS.map((t) => ({ ...t, name: `[3b voice] ${t.name}` })),
  ...STEP3C_TESTS.map((t) => ({ ...t, name: `[3c backup] ${t.name}` })),
  ...REPORT_TESTS.map((t) => ({ ...t, name: `[report] ${t.name}` })),
];

const TESTS = ALL_TESTS.filter((t) => t.name.toLowerCase().includes(GREP));

async function runAll() {
  const tbody = document.getElementById('results');
  let passed = 0;
  for (const [i, t] of TESTS.entries()) {
    let ok = true, detail = '';
    try { await t.run(); } catch (e) { ok = false; detail = String(e.message).replace(/[<>&]/g, ' '); }
    if (ok) passed++;
    tbody.insertAdjacentHTML('beforeend',
      `<tr><td>${i + 1}</td><td>${t.name}</td><td class="${ok ? 'pass' : 'fail'}">${ok ? 'PASS' : 'FAIL'}</td><td>${detail}</td></tr>`);
  }
  const verdict = passed === TESTS.length ? 'PASS' : 'FAIL';
  document.getElementById('summary').textContent = `${verdict}: ${passed}/${TESTS.length} tests passed`;
  document.title = `${verdict} ${passed}/${TESTS.length}`;
  document.body.dataset.done = 'true';
}

runAll();
