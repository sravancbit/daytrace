/* =========================================================================
   report-config.js — EVERY rule of the medication report lives here.

   Edit this file to change what the report measures, how a trend is
   decided, and the order of the doctor sheet. No other file needs to
   change. (Decisions: PROJECT_SPEC.md → "Medication report".)

   How a question becomes a trend label:
   1. Each answer scores  good = +1, neutral = 0, concern = −1.
      concern = the option's `adverse: true` in categories.js;
      good    = the option ids listed in `good` below.
   2. A day's score is the average of that day's answers (repeatable
      questions may be answered several times a day).
      Day is "good" if score ≥ dayThreshold, "concern" if ≤ −dayThreshold.
   3. Over the period (days with an answer only):
        fewer than minDays            → "few days" (never silently dropped:
                                        pronounced ones go to "Check before
                                        leaving out")
        2nd half avg − 1st half avg ≥ trendChange  → Improving
                                    ≤ −trendChange → Worsening
        good days ≥ steadyShare       → Steady – good
        concern days ≥ steadyShare    → Steady – concern
        otherwise                     → No significant change
   ========================================================================= */

export const REPORT_RULES = {
  minDays: 4,          // fewer days with an answer = "few days"
  dayThreshold: 0.5,   // day score needed to count as a good / concern day
  steadyShare: 0.6,    // share of days needed for "Steady"
  trendChange: 0.5,    // change in average score (−1…+1 scale) for a trend
  // Days marked "Not taken today" are left out of the trends (listed in My analysis)
  excludeDaysWithoutMedication: true,
  // Time of day bands for repeatable questions (24h clock, start hour)
  timeBands: [
    { id: 'morning', label: 'Morning', from: 0 },
    { id: 'afternoon', label: 'Afternoon', from: 12 },
    { id: 'evening', label: 'Evening', from: 17 },
  ],
  // Doctor sheet: notes shown in full up to this length when no AI reply is pasted
  noteQuoteMax: 180,
  // A symptom is mentioned on the doctor sheet if seen on at least this many days
  symptomMinDays: 2,
};

/*
   Sections of the doctor sheet, in the order they are talked about
   (owner's order). concernFirst: list concerns before good findings
   (stimming increase first). `keywords` route a note to a section when no AI reply
   is pasted (a note goes to the section with most keyword hits).
*/
export const REPORT_SECTIONS = [
  {
    id: 'helped', title: 'What helped', concernFirst: false,
    keywords: ['task', 'start', 'focus', 'concentrat', 'productiv', 'motivat', 'done', 'finish', 'calm', 'clear', 'organis', 'organiz', 'procrastinat', 'mood', 'better', 'energy'],
  },
  {
    id: 'traits', title: 'Stimming and autistic traits', concernFirst: true,
    keywords: ['stim', 'repetitive', 'sensory', 'noise', 'loud', 'light', 'texture', 'routine', 'transition', 'mask', 'social', 'overload', 'shutdown', 'meltdown', 'autis', 'rocking', 'fidget', 'tapping', 'pacing', 'loop'],
  },
  {
    id: 'wear_off', title: 'When it wears off', concernFirst: true,
    keywords: ['wear', 'wore off', 'crash', 'rebound', 'evening', 'night', 'later in the day', 'comedown', 'come down'],
  },
  {
    id: 'physical', title: 'Physical effects', concernFirst: true,
    keywords: ['sleep', 'appetite', 'eat', 'food', 'hungry', 'meal', 'headache', 'heart', 'dry mouth', 'stomach', 'nausea', 'jaw', 'sweat', 'dizz', 'tired', 'jitter', 'weight', 'thirst'],
  },
];

/*
   What is measured. `section` = which doctor-sheet section it belongs to.
   `good` = option ids that count as good (everything not adverse and not
   good counts as neutral). `ignore` = answers that are not data
   (e.g. "Not yet" for wear-off). `pronounced` = answers always listed
   with their dates, even if rare (e.g. a meltdown on one day).
   `goodText` / `concernText` = how a day is described in the sheet.
*/
export const REPORT_MEASURES = [
  // ---- What helped
  { id: 'starting_tasks', category: 'starting_tasks', section: 'helped', label: 'Starting tasks',
    good: [4, 5], pronounced: [1], goodText: 'easy', concernText: 'hard' },
  { id: 'focus', category: 'focus', section: 'helped', label: 'Focus',
    good: ['mostly_focused', 'locked_in'], pronounced: [], goodText: 'focused', concernText: 'scattered, distracted or stuck' },
  { id: 'mood', category: 'mood', section: 'helped', label: 'Mood',
    good: ['good'], pronounced: ['tearful'], goodText: 'good', concernText: 'low, flat, irritable, anxious or wired' },

  // ---- Stimming and autistic traits (stimming first, as the owner asked)
  { id: 'repetitive', category: 'autistic_traits', item: 'repetitive', section: 'traits', label: 'Repetitive thoughts / stimming',
    good: ['less'], goodText: 'less than usual', concernText: 'more than usual' },
  { id: 'sensory', category: 'autistic_traits', item: 'sensory', section: 'traits', label: 'Sensory sensitivity',
    good: ['less'], goodText: 'less than usual', concernText: 'more than usual' },
  { id: 'routine', category: 'autistic_traits', item: 'routine', section: 'traits', label: 'Need for routine / transitions',
    good: ['less'], goodText: 'less than usual', concernText: 'more than usual' },
  { id: 'social_energy', category: 'autistic_traits', item: 'social_energy', section: 'traits', label: 'Social energy',
    good: ['more'], goodText: 'more than usual', concernText: 'less than usual' },
  { id: 'masking', category: 'autistic_traits', item: 'masking', section: 'traits', label: 'Masking effort',
    good: ['less'], goodText: 'less than usual', concernText: 'more than usual' },
  { id: 'overload', category: 'autistic_traits', item: 'overload', section: 'traits', label: 'Overload',
    good: [], pronounced: ['shutdown', 'meltdown'], goodText: 'none', concernText: 'close to overload or worse' },

  // ---- When it wears off
  { id: 'wear_off', category: 'wear_off', section: 'wear_off', label: 'Wear-off',
    good: ['smooth'], ignore: ['not_yet'], pronounced: ['crash'], goodText: 'smooth', concernText: 'a dip or crash' },

  // ---- Physical effects
  { id: 'sleep', category: 'sleep', section: 'physical', label: 'Sleep quality',
    good: [4, 5], pronounced: [1], goodText: 'good', concernText: 'poor' },
  { id: 'sleep_hours', category: 'sleep_hours', section: 'physical', label: 'Sleep hours',
    good: ['7', '8', '9+'], goodText: '7 hours or more', concernText: '5 hours or less' },
  { id: 'appetite', category: 'appetite', section: 'physical', label: 'Appetite',
    good: ['normal'], goodText: 'normal', concernText: 'reduced or skipped meals' },
  { id: 'physical', category: 'physical', section: 'physical', label: 'Physical / sensory effects',
    good: ['none'], pronounced: ['strong'], goodText: 'none', concernText: 'noticeable or strong' },
];

// Multi-choice symptoms (counted per day) and the wear-off time follow-up
export const SYMPTOMS_CATEGORY = 'physical_symptoms';
export const WEAR_OFF_TIME_CATEGORY = 'wear_off_time';
export const MEDICATION_CATEGORY = 'medication';

// Notes: a sentence with "?" or starting like this becomes a question for the doctor
export const NOTE_QUESTION_STARTS = ['ask doctor', 'ask the doctor', 'ask dr', 'question for doctor', 'question for the doctor'];
