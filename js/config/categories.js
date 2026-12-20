/* =========================================================================
   categories.js — EVERY category, question and answer option lives here.

   This is the one file to edit to change what DayTrace asks.

   Field guide:
   - id        Permanent key used when saving data. NEVER change an id
               after logs exist, or old logs lose their link. Labels can
               be renamed freely.
   - label     Short name shown in lists and the calendar.
   - question  What the Log screen asks.
   - type      How the answer is chosen:
                 'single'  pick one option
                 'multi'   pick any number of options (tags)
                 'hour'    hour tiles (see js/config/app-config.js)
                 'group'   several sub-questions (see items)
   - frequency 'daily'      answered once a day; afterwards only edited
                            (shown together in the "Daily" tile)
               'repeatable' can be answered several times a day
                            ("Answer again"; one card per time answered)
   - when      When the question surfaces on the Log screen:
                 'morning'  first thing in the day
                 'anytime'  any time of day
                 'evening'  end of day only
   - options   [{ id, label, adverse }]. For 1–5 scales, the id is the number.
               adverse: true marks an answer as a concern; concerns are
               shown first (highlighted) on the Calendar timeline.
   - followUp  Optional extra question asked right after this one.
   - order     The list order below is the order questions are asked.
   ========================================================================= */

// Option sets for the autistic traits (rated against your usual self).
// For most traits "More than usual" is the concern…
const MORE_IS_CONCERN = [
  { id: 'less', label: 'Less than usual' },
  { id: 'usual', label: 'Usual' },
  { id: 'more', label: 'More than usual', adverse: true },
];
// …but for social energy, "Less than usual" is the concern.
const LESS_IS_CONCERN = [
  { id: 'less', label: 'Less than usual', adverse: true },
  { id: 'usual', label: 'Usual' },
  { id: 'more', label: 'More than usual' },
];

export const CATEGORIES = [
  // ---------------------------------------------------------------- morning
  {
    id: 'medication',
    frequency: 'daily',
    label: 'Medication time',
    question: 'When did you take your medication?',
    type: 'hour',
    when: 'morning',
    // Extra option shown after the hour tiles
    options: [{ id: 'not_taken', label: 'Not taken today', adverse: true }],
  },
  {
    id: 'sleep',
    frequency: 'daily',
    label: 'Sleep last night',
    question: 'How did you sleep last night?',
    type: 'single',
    when: 'morning',
    options: [
      { id: 1, label: '1 Very poor', adverse: true },
      { id: 2, label: '2 Poor', adverse: true },
      { id: 3, label: '3 OK' },
      { id: 4, label: '4 Good' },
      { id: 5, label: '5 Very good' },
    ],
    followUp: {
      id: 'sleep_hours',
      question: 'Roughly how many hours?',
      type: 'single',
      options: [
        { id: '4-', label: '≤4', adverse: true }, { id: '5', label: '5', adverse: true }, { id: '6', label: '6' },
        { id: '7', label: '7' }, { id: '8', label: '8' }, { id: '9+', label: '9+' },
      ],
    },
  },

  // ---------------------------------------------------------------- anytime
  {
    id: 'starting_tasks',
    frequency: 'repeatable',
    label: 'Starting tasks',
    question: 'How easy was it to start tasks?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 1, label: "1 Couldn't start", adverse: true },
      { id: 2, label: '2 Very hard', adverse: true },
      { id: 3, label: '3 Took effort' },
      { id: 4, label: '4 Fairly easy' },
      { id: 5, label: '5 Effortless' },
    ],
  },
  {
    id: 'focus',
    frequency: 'repeatable',
    label: 'Focus',
    question: 'How is your focus?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 'scattered', label: 'Scattered', adverse: true },
      { id: 'distracted', label: 'Easily distracted', adverse: true },
      { id: 'mostly_focused', label: 'Mostly focused' },
      { id: 'locked_in', label: 'Locked in' },
      { id: 'hyperfocused', label: 'Hyperfocused (stuck)', adverse: true },
    ],
  },
  {
    id: 'mood',
    frequency: 'repeatable',
    label: 'Mood & affect',
    question: 'How is your mood?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 'low_sad', label: 'Low / sad', adverse: true },
      { id: 'flat_numb', label: 'Flat / numb', adverse: true },
      { id: 'tearful', label: 'Tearful', adverse: true },
      { id: 'irritable', label: 'Irritable', adverse: true },
      { id: 'anxious', label: 'Anxious', adverse: true },
      { id: 'neutral', label: 'Neutral' },
      { id: 'good', label: 'Good' },
      { id: 'elevated', label: 'Elevated / wired', adverse: true },
    ],
  },
  {
    id: 'physical',
    frequency: 'repeatable',
    label: 'Physical & sensory',
    question: 'Any physical or sensory effects?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 'none', label: 'None' },
      { id: 'mild', label: 'Mild' },
      { id: 'noticeable', label: 'Noticeable', adverse: true },
      { id: 'strong', label: 'Strong', adverse: true },
    ],
    // Asked only if the answer is not "None". Symptoms count as concerns
    // when the overall level above is a concern (Noticeable / Strong).
    followUp: {
      id: 'physical_symptoms',
      question: 'Which ones?',
      type: 'multi',
      options: [
        { id: 'appetite_loss', label: 'Appetite loss' },
        { id: 'dry_mouth', label: 'Dry mouth' },
        { id: 'headache', label: 'Headache' },
        { id: 'racing_heart', label: 'Racing heart' },
        { id: 'jittery', label: 'Jittery' },
        { id: 'tired', label: 'Tired / sleepy' },
        { id: 'stomach', label: 'Stomach upset' },
        { id: 'sound_light', label: 'Sound / light sensitivity' },
        { id: 'jaw', label: 'Jaw clenching' },
        { id: 'sweating', label: 'Sweating' },
        { id: 'dizziness', label: 'Dizziness' },
        { id: 'picking_tics', label: 'Skin picking / nail biting / tics' },
        { id: 'other', label: 'Other' },
      ],
    },
  },
  {
    id: 'appetite',
    frequency: 'repeatable',
    label: 'Appetite',
    question: 'How is your appetite?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 'normal', label: 'Normal' },
      { id: 'reduced', label: 'Reduced', adverse: true },
      { id: 'skipped_meal', label: 'Skipped a meal', adverse: true },
      { id: 'forced', label: 'Had to force myself to eat', adverse: true },
    ],
  },

  // ---------------------------------------------------------------- evening
  {
    id: 'wear_off',
    frequency: 'daily',
    label: 'Wear-off',
    question: 'How did the medication wear off?',
    type: 'single',
    when: 'evening',
    options: [
      { id: 'not_yet', label: 'Not yet' },
      { id: 'smooth', label: 'Smooth / gradual' },
      { id: 'dip', label: 'Noticeable dip', adverse: true },
      { id: 'crash', label: 'Crash / rebound', adverse: true },
    ],
    // Approx wear-off time, as hour tiles (asked unless "Not yet")
    followUp: {
      id: 'wear_off_time',
      question: 'Roughly when?',
      type: 'hour',
    },
  },
  {
    id: 'autistic_traits',
    frequency: 'daily',
    label: 'Autistic traits',
    question: 'Compared with your usual self today:',
    type: 'group',
    when: 'evening',
    items: [
      { id: 'sensory', label: 'Sensory sensitivity', options: MORE_IS_CONCERN },
      { id: 'routine', label: 'Need for routine / transitions', options: MORE_IS_CONCERN },
      { id: 'social_energy', label: 'Social energy', options: LESS_IS_CONCERN },
      { id: 'masking', label: 'Masking effort', options: MORE_IS_CONCERN },
      { id: 'repetitive', label: 'Repetitive thoughts / stimming', options: MORE_IS_CONCERN },
      {
        id: 'overload',
        label: 'Overload events',
        options: [
          { id: 'none', label: 'None' },
          { id: 'close', label: 'Close to overload', adverse: true },
          { id: 'shutdown', label: 'Shutdown', adverse: true },
          { id: 'meltdown', label: 'Meltdown', adverse: true },
        ],
      },
    ],
  },
];

// Look up a category by id, e.g. getCategory('focus')
export function getCategory(id) {
  return CATEGORIES.find((c) => c.id === id);
}
