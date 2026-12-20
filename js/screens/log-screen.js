/* =========================================================================
   log-screen.js — the Log screen (the app's home screen).

   Step 2: placeholder only.
   Step 3 will add the one-question-at-a-time flow (answer, Skip, Back,
   "All" view), the mic button and auto-saving.
   ========================================================================= */

import { CATEGORIES } from '../config/categories.js';

export function render(container) {
  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short',
  });

  container.innerHTML = `
    <header class="screen-header">
      <h1>Today</h1>
      <span class="sub">${today}</span>
    </header>
    <div class="placeholder">
      Questions will appear here (built in Step 3).<br><br>
      ${CATEGORIES.length} categories are set up in
      <code>js/config/categories.js</code>.
    </div>
  `;
}
