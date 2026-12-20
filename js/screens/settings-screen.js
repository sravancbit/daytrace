/* =========================================================================
   settings-screen.js — reminder time, Gemini key, recordings, backup.

   Parts are added as features need them; the full screen is Step 9.
   Now: link to the device check page (used for the Step 3b voice test).
   ========================================================================= */

export function render(container) {
  container.innerHTML = `
    <header class="screen-header">
      <h1>Settings</h1>
    </header>
    <section class="settings-section">
      <h2 class="section-title">Device</h2>
      <a class="btn" href="check.html">Device check &amp; voice test</a>
    </section>
    <div class="placeholder">More settings will appear here.</div>
  `;
}
