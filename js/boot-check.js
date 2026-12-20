/* =========================================================================
   boot-check.js — shows startup problems ON SCREEN instead of a blank page.

   Phones have no easy developer console, so if anything fails while the
   app starts, this prints the error where you can read (and screenshot) it.

   This is deliberately a plain (non-module) script using old-style
   JavaScript, so it still runs on browsers that can't run the app itself.
   ========================================================================= */

(function () {
  var errors = [];

  function show(title, details) {
    var box = document.getElementById('boot-error');
    if (!box) {
      box = document.createElement('pre');
      box.id = 'boot-error';
      box.style.cssText = 'white-space:pre-wrap;font:13px/1.4 monospace;color:#b00020;' +
        'background:#fff3f3;border:1px solid #f0c0c0;border-radius:10px;padding:12px;margin:12px;';
      document.body.insertBefore(box, document.body.firstChild);
    }
    box.textContent = 'DayTrace: ' + title + '\n\n' + details +
      '\n\nBrowser: ' + navigator.userAgent + '\nPage: ' + location.href;
  }

  // Any script error or failed promise while running
  window.addEventListener('error', function (e) {
    var where = e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : '';
    // Failed file loads (e.g. a script 404) arrive here with no message
    var msg = e.message || ('Could not load ' + (e.target && (e.target.src || e.target.href)));
    errors.push(msg + where);
    show('an error occurred', errors.join('\n'));
  }, true);

  window.addEventListener('unhandledrejection', function (e) {
    errors.push(String(e.reason && (e.reason.stack || e.reason)));
    show('an error occurred', errors.join('\n'));
  });

  // If the app hasn't drawn its first screen within 5 seconds, say so
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (!document.body.hasAttribute('data-app-started')) {
        show('the app did not start', errors.length ? errors.join('\n') : 'No error was reported.');
      }
    }, 5000);
  });
})();
