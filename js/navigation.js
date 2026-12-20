/* =========================================================================
   navigation.js — moving between screens with an instruction attached.

   Example: the Calendar's "Check in again" opens the Log screen and tells
   it which day/time and which questions to ask:
     navigate('log', { mode: 'again', day: '2026-12-19', time: Date })

   The receiving screen calls takeIntent() once when it opens.
   ========================================================================= */

let pending = null;

/** Go to a screen ('log', 'calendar', 'settings'), optionally with an intent */
export function navigate(route, intent = null) {
  pending = intent;
  if (location.hash === '#' + route) {
    // Already on that screen: redraw it so it picks up the intent
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = route;
  }
}

/** The intent passed to this screen (returned once, then cleared) */
export function takeIntent() {
  const i = pending;
  pending = null;
  return i;
}
