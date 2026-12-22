/* =========================================================================
   ai-prompt.js — the copy/paste AI step (owner choice: no API key).

   1. buildPrompt(analysis, sheet, questions) → the exact text to paste into
      the Gemini or Claude app (instructions + findings + notes).
   2. parseReply(text) → { helped, traits, wear_off, physical, also,
      questions } (lists of bullets), or throws with a readable message.

   The AI only works on the NOTES: it groups them under the doctor-sheet
   sections as short bullets. All numbers stay the app's own.
   No name, no medication name and no recordings are sent.
   ========================================================================= */

import { shortDay } from './doctor-sheet.js';

// Reply sections: marker → key in the parsed result
export const REPLY_SECTIONS = [
  ['HELPED', 'helped'],
  ['TRAITS', 'traits'],
  ['WEAR_OFF', 'wear_off'],
  ['PHYSICAL', 'physical'],
  ['ALSO_NOTICED', 'also'],
  ['QUESTIONS', 'questions'],
];

const clock = (iso) => String(iso).slice(11, 16);

export function buildPrompt(analysis, sheet, questions = []) {
  const findings = sheet.sections.map((s) => `${s.title}:\n${s.bullets.map((b) => `- ${b}`).join('\n')}`).join('\n\n');
  const notes = analysis.notes.length
    ? analysis.notes.map((n) => `[${shortDay(n.day)}, ${clock(n.time)}] ${n.text.replace(/\s+/g, ' ')}`).join('\n')
    : '(no notes)';
  const own = questions.filter((q) => q.trim()).map((q) => `- ${q.trim()}`).join('\n') || '(none)';
  const markers = REPLY_SECTIONS.map(([m]) => `=== ${m} ===\n- …`).join('\n');

  return `I am preparing for a short doctor appointment about my ADHD medication (10–15 minutes). I find free conversation hard, so I need short talking points.

Below are (A) findings my tracking app already calculated and (B) my own notes with dates.

YOUR TASK: turn MY NOTES into short bullet points, grouped under these sections:
- HELPED: positive effects of the medication (starting tasks, focus, mood, getting things done)
- TRAITS: stimming and autistic traits (sensory, routine, masking, social energy, overload)
- WEAR_OFF: what happens when the medication wears off
- PHYSICAL: sleep, appetite and physical symptoms
- ALSO_NOTICED: anything important in my notes that fits none of the above
- QUESTIONS: questions or worries in my notes that I may want to ask the doctor (skip ones already in "My questions")

RULES:
- Use only what my notes say. Do not invent, guess, diagnose or give medical advice.
- Mention every specific behaviour I describe. Do not drop any.
- When a note compares before and now, write it as "Before: … Now: …".
- First person ("I …"), plain words, under 25 words per bullet, at most 5 bullets per section.
- End each bullet with the note's date in brackets, e.g. (24 Dec).
- Do not repeat the numbers from the findings and do not add numbers of your own. The findings are only there so you know what the notes relate to.
- If a section has nothing, write "- none".

REPLY IN EXACTLY THIS FORMAT, with nothing before or after it:
${markers}
=== END ===

(A) FINDINGS (${sheet.period}):
${findings}

(B) MY NOTES:
${notes}

MY QUESTIONS (already on my list):
${own}
`;
}

/**
 * Read the AI's reply. Accepts small variations (bold markers, code fences,
 * "*" or "•" bullets). Throws if a section is missing or the reply was cut off.
 */
export function parseReply(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const result = {};
  let current = null;
  let ended = false;
  for (const raw of lines) {
    const line = raw.trim().replace(/^[*_#`>\s]+|[*_`\s]+$/g, '');
    const marker = /^=+\s*([A-Za-z_ ]+?)\s*=+$/.exec(line);
    if (marker) {
      const name = marker[1].toUpperCase().replace(/\s+/g, '_');
      if (name === 'END') { ended = true; break; }
      const found = REPLY_SECTIONS.find(([m]) => m === name);
      current = found ? found[1] : null;
      if (current) result[current] = result[current] || [];
      continue;
    }
    if (!current) continue;
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(raw.trim());
    const value = (bullet ? bullet[1] : raw.trim()).replace(/\*\*/g, '').trim();
    if (!value || /^none\.?$/i.test(value) || value === '…') continue;
    result[current].push(value);
  }
  const missing = REPLY_SECTIONS.filter(([, key]) => !result[key]).map(([m]) => m);
  if (!Object.keys(result).length) throw new Error('This does not look like the AI reply. Copy the whole reply, from "=== HELPED ===" to "=== END ===".');
  if (missing.length) throw new Error(`The reply is missing: ${missing.join(', ')}. Copy the whole reply and paste it again.`);
  if (!ended) throw new Error('The reply looks cut off (no "=== END ==="). Copy the whole reply and paste it again.');
  return result;
}
