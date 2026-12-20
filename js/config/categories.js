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
   - when      When the question surfaces on the Log screen:
                 'morning'  first thing in the day
                 'anytime'  any time of day
                 'evening'  end of day only
   - options   [{ id, label }]. For 1–5 scales, the id is the number.
   - followUp  Optional extra question asked right after this one.
   - order     The list order below is the order questions are asked.
   ========================================================================= */

// Reused option set for the autistic traits (rated against your usual self)
const RELATIVE_TO_USUAL = [
  { id: 'less', label: 'Less than usual' },
  { id: 'usual', label: 'Usual' },
  { id: 'more', label: 'More than usual' },
];

export const CATEGORIES = [
  // ---------------------------------------------------------------- morning
  {
    id: 'medication',
    label: 'Medication time',
    question: 'When did you take your medication?',
    type: 'hour',
    when: 'morning',
    // Extra option shown next to the hour tiles
    options: [{ id: 'skipped', label: 'Skipped (not taken)' }],
  },
  {
    id: 'sleep',
    label: 'Sleep last night',
    question: 'How did you sleep last night?',
    type: 'single',
    when: 'morning',
    options: [
      { id: 1, label: '1 Very poor' },
      { id: 2, label: '2 Poor' },
      { id: 3, label: '3 OK' },
      { id: 4, label: '4 Good' },
      { id: 5, label: '5 Very good' },
    ],
    followUp: {
      id: 'sleep_hours',
      question: 'Roughly how many hours?',
      type: 'single',
      // NOTE: tile values to be confirmed with owner in Step 3
      options: [
        { id: '4-', label: '≤4' }, { id: '5', label: '5' }, { id: '6', label: '6' },
        { id: '7', label: '7' }, { id: '8', label: '8' }, { id: '9+', label: '9+' },
      ],
    },
  },

  // ---------------------------------------------------------------- anytime
  {
    id: 'starting_tasks',
    label: 'Starting tasks',
    question: 'How easy was it to start tasks?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 1, label: "1 Couldn't start" },
      { id: 2, label: '2 Very hard' },
      { id: 3, label: '3 Took effort' },
      { id: 4, label: '4 Fairly easy' },
      { id: 5, label: '5 Effortless' },
    ],
  },
  {
    id: 'focus',
    label: 'Focus',
    question: 'How is your focus?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 'scattered', label: 'Scattered' },
      { id: 'distracted', label: 'Easily distracted' },
      { id: 'mostly_focused', label: 'Mostly focused' },
      { id: 'locked_in', label: 'Locked in' },
      { id: 'hyperfocused', label: 'Hyperfocused (stuck)' },
    ],
  },
  {
    id: 'mood',
    label: 'Mood & affect',
    question: 'How is your mood?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 'low_sad', label: 'Low / sad' },
      { id: 'flat_numb', label: 'Flat / numb' },
      { id: 'tearful', label: 'Tearful' },
      { id: 'irritable', label: 'Irritable' },
      { id: 'anxious', label: 'Anxious' },
      { id: 'neutral', label: 'Neutral' },
      { id: 'good', label: 'Good' },
      { id: 'elevated', label: 'Elevated / wired' },
    ],
  },
  {
    id: 'physical',
    label: 'Physical & sensory',
    question: 'Any physical or sensory effects?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 'none', label: 'None' },
      { id: 'mild', label: 'Mild' },
      { id: 'noticeable', label: 'Noticeable' },
      { id: 'strong', label: 'Strong' },
    ],
    // Asked only if the answer is not "None" (logic built in Step 3)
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
    label: 'Appetite',
    question: 'How is your appetite?',
    type: 'single',
    when: 'anytime',
    options: [
      { id: 'normal', label: 'Normal' },
      { id: 'reduced', label: 'Reduced' },
      { id: 'skipped_meal', label: 'Skipped a meal' },
      { id: 'forced', label: 'Had to force myself to eat' },
    ],
  },

  // ---------------------------------------------------------------- evening
  {
    id: 'wear_off',
    label: 'Wear-off',
    question: 'How did the medication wear off?',
    type: 'single',
    when: 'evening',
    options: [
      { id: 'not_yet', label: 'Not yet' },
      { id: 'smooth', label: 'Smooth / gradual' },
      { id: 'dip', label: 'Noticeable dip' },
      { id: 'crash', label: 'Crash / rebound' },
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
    label: 'Autistic traits',
    question: 'Compared with your usual self today:',
    type: 'group',
    when: 'evening',
    items: [
      { id: 'sensory', label: 'Sensory sensitivity', options: RELATIVE_TO_USUAL },
      { id: 'routine', label: 'Need for routine / transitions', options: RELATIVE_TO_USUAL },
      { id: 'social_energy', label: 'Social energy', options: RELATIVE_TO_USUAL },
      { id: 'masking', label: 'Masking effort', options: RELATIVE_TO_USUAL },
      { id: 'repetitive', label: 'Repetitive thoughts / stimming', options: RELATIVE_TO_USUAL },
      {
        id: 'overload',
        label: 'Overload events',
        options: [
          { id: 'none', label: 'None' },
          { id: 'close', label: 'Close to overload' },
          { id: 'shutdown', label: 'Shutdown' },
          { id: 'meltdown', label: 'Meltdown' },
        ],
      },
    ],
  },
];

// Look up a category by id, e.g. getCategory('focus')
export function getCategory(id) {
  return CATEGORIES.find((c) => c.id === id);
}
