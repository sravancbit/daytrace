/* =========================================================================
   app-config.js — app-wide numbers in one place.
   Edit values here; no other file needs to change.
   ========================================================================= */

export const APP_CONFIG = {
  // Taps within this many minutes are grouped into one log entry
  entryGroupingMinutes: 5,

  // Medication time tiles: shown hours (24h clock). 6 → 6 AM, 19 → 7 PM.
  // Hours outside this range are collapsed behind "Show later hours".
  medicationHours: { first: 6, last: 19 },
};
