/* =========================================================================
   app-config.js — app-wide numbers in one place.
   Edit values here; no other file needs to change.
   ========================================================================= */

export const APP_CONFIG = {
  // Taps within this many minutes are grouped into one log entry
  entryGroupingMinutes: 5,

  // Questions shown per screen on the Log screen
  questionsPerPage: 4,

  // Medication time tiles: hours shown up front (24h clock). 6 → 6 AM, 19 → 7 PM.
  // Other hours are hidden behind "Show other hours".
  medicationHours: { first: 6, last: 19 },

  // Wear-off time tiles: 12 PM – 11 PM up front, others behind "Show other hours"
  wearOffHours: { first: 12, last: 23 },

  // Evening questions (wear-off, autistic traits) appear from this hour…
  eveningStartHour: 18,
  // …or this many hours after the logged medication time, if that is earlier
  wearOffHoursAfterMedication: 8,

  // Voice notes: longest recording (seconds) and dictation language
  voiceNoteMaxSeconds: 180,
  speechLanguage: 'en-IN',

  // Settings → "Delete old recordings": choices in days (0 = all recordings)
  recordingCleanupChoices: [30, 7, 0],
};
