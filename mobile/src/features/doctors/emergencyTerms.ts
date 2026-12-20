/**
 * Searches that can mean an emergency. Kept in the app, so that the call button also shows when the
 * backend cannot be reached. A needless match only adds a button, so the list is generous. The
 * hospital's doctors have to review it before launch, as they do the backend's `doctor-terms.ts`.
 */
const PHRASES = [
  'chest pain, chest tightness, chest pressure, heart attack, cardiac arrest',
  'stroke, paralysis, paralysed, paralyzed, face drooping, slurred speech',
  'breathless, breathlessness, shortness of breath, short of breath, choking, choked',
  'difficulty breathing, trouble breathing, hard to breathe, not breathing, stopped breathing',
  'cant breathe, cannot breathe, can not breathe, unable to breathe',
  'unconscious, unresponsive, not waking, collapsed, fainted, fainting',
  'seizure, fits, convulsion, head injury, accident, electric shock, drowning',
  'heavy bleeding, severe bleeding, bleeding heavily, bleeding wont stop, bleeding not stopping',
  'vomiting blood, vomit blood, coughing blood, cough blood',
  'poison, poisoning, poisoned, overdose, snake bite, snakebite, severe burn',
  'suicide, suicidal, anaphylaxis, severe allergic reaction',
]
  .join(', ')
  .split(', ')
  .map((phrase) => phrase.split(' '));

/** Whether the text has every word of such a phrase, in any order: "pain in my chest" counts. */
export function mayBeEmergency(text: string): boolean {
  const typed = text
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/[^a-z]+/);
  return PHRASES.some((phrase) =>
    phrase.every((word) => typed.includes(word) || typed.includes(`${word}s`)),
  );
}
