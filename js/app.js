/* =========================================================================
   app.js — starts DayTrace and switches between screens.

   How navigation works:
   - Each tab is a link like "#log". When the part after "#" changes,
     we draw the matching screen into <main id="screen">.
   - Using "#" addresses means the phone's back gesture also works,
     and the app opens straight onto the Log screen (no start screen).

   To add a new screen: create js/screens/<name>-screen.js exporting
   render(container) (and optionally leave(), called when another screen
   opens), import it below, and add it to ROUTES.
   ========================================================================= */

import { configureDb } from './storage/db.js';
import { setClock } from './logic/time.js';
import { startAutoBackup } from './backup/backup.js';
import * as logScreen from './screens/log-screen.js';
import * as calendarScreen from './screens/calendar-screen.js';
import * as reportScreen from './screens/report-screen.js';
import * as settingsScreen from './screens/settings-screen.js';

// Route name (the part after "#") → screen module
const ROUTES = {
  log: logScreen,
  calendar: calendarScreen,
  report: reportScreen,
  settings: settingsScreen,
};

const DEFAULT_ROUTE = 'log';

// ---- Test mode --------------------------------------------------------
// The automated tests open the app as index.html?db=test, which uses a
// separate test database so real data is never touched. In test mode only,
// &now=2026-12-20T10:00 fixes the clock (to test morning/evening behaviour).
const params = new URLSearchParams(location.search);
if (params.get('db') === 'test') {
  configureDb('daytrace-test');
  if (params.get('now')) {
    const fixed = new Date(params.get('now')).getTime();
    const started = Date.now();
    setClock(() => new Date(fixed + (Date.now() - started)));
  }
}

// Ask the phone to keep our data permanently (not clear it when space is low)
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

function currentRoute() {
  const name = location.hash.replace('#', '');
  return ROUTES[name] ? name : DEFAULT_ROUTE;
}

let shownRoute = null;

function showScreen() {
  const route = currentRoute();
  const container = document.getElementById('screen');

  // Let the screen being left finish what it was doing (e.g. save a recording)
  if (shownRoute && ROUTES[shownRoute].leave) ROUTES[shownRoute].leave();
  shownRoute = route;

  container.innerHTML = '';
  ROUTES[route].render(container);

  // Highlight the active tab
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.route === route);
  });

  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', showScreen);
showScreen();

// Google Drive backup: runs after changes, on start, online and reopen (Step 3c)
startAutoBackup();

// Tells js/boot-check.js that startup succeeded
document.body.setAttribute('data-app-started', '');
