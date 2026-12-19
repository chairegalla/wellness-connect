/**
 * The symptoms and everyday words patients type, and the specialties that see them, most likely
 * first. It only helps to find a doctor and is not medical advice. The hospital's doctors have to
 * review it before launch. The specialty names must match those of the hospital system.
 */
const TERMS: [words: string, specialties: string[]][] = [
  ['fever, cold, flu, body pain, weakness, tiredness, fatigue', ['General Medicine']],
  ['physician, general physician, family doctor, checkup, check up', ['General Medicine']],
  ['vomiting, loose motions, diarrhoea, diarrhea, acidity, gas', ['General Medicine']],
  ['stomach pain, stomach ache, abdominal pain, constipation', ['General Medicine']],
  ['infection, dengue, malaria, typhoid, jaundice', ['General Medicine']],
  ['urine, urination, kidney', ['General Medicine']],
  ['weight loss', ['General Medicine', 'Endocrinology']],
  ['bp, blood pressure, hypertension, cholesterol', ['General Medicine', 'Cardiology']],
  ['chest pain, chest tightness', ['Cardiology', 'Pulmonology', 'General Medicine']],
  ['heart, palpitations, heartbeat, cardiologist', ['Cardiology']],
  ['swollen legs, swollen feet', ['Cardiology', 'General Medicine']],
  ['cough', ['Pulmonology', 'General Medicine', 'ENT']],
  ['breathing, breathless, breathlessness', ['Pulmonology', 'Cardiology']],
  ['shortness of breath', ['Pulmonology', 'Cardiology']],
  ['asthma, wheezing, lung, tb, tuberculosis, copd, pulmonologist', ['Pulmonology']],
  ['snoring', ['ENT', 'Pulmonology']],
  ['child, children, baby, infant, newborn, kid', ['Paediatrics']],
  ['vaccination, vaccine, immunisation, immunization', ['Paediatrics', 'General Medicine']],
  ['paediatrician, pediatrician, pediatrics', ['Paediatrics']],
  ['pregnancy, pregnant, antenatal, delivery', ['Obstetrics and Gynaecology']],
  ['period, periods, menstrual, menopause, white discharge', ['Obstetrics and Gynaecology']],
  ['pcos, pcod, infertility', ['Obstetrics and Gynaecology', 'Endocrinology']],
  [
    'gynaecologist, gynecologist, gynecology, obstetrician, obgyn, women',
    ['Obstetrics and Gynaecology'],
  ],
  ['back pain, backache, neck pain, sciatica', ['Orthopaedics', 'Neurology']],
  ['joint, knee, shoulder, hip, leg, foot, ankle, arm, elbow, wrist, hand', ['Orthopaedics']],
  ['bone, fracture, sprain, arthritis', ['Orthopaedics']],
  ['orthopaedician, orthopedician, orthopedic, orthopedics', ['Orthopaedics']],
  ['skin, rash, acne, pimple, itching, eczema, psoriasis, mole', ['Dermatology']],
  ['allergy', ['Dermatology', 'ENT', 'Pulmonology']],
  ['dandruff, nail, dermatologist', ['Dermatology']],
  ['hair loss, hair fall', ['Dermatology', 'Endocrinology']],
  ['ear, nose, throat, hearing, tonsils, tonsillitis, sinus, sinusitis', ['ENT']],
  ['nosebleed, hoarse voice', ['ENT']],
  ['diabetes, sugar, blood sugar, thyroid, hormone, endocrinologist', ['Endocrinology']],
  ['weight gain, obesity', ['Endocrinology', 'General Medicine']],
  ['headache', ['General Medicine', 'Neurology']],
  ['migraine, seizure, fits, epilepsy, stroke, paralysis, tremor', ['Neurology']],
  ['numbness, tingling, memory loss, nerve, neurologist', ['Neurology']],
  ['dizziness, giddiness, vertigo', ['Neurology', 'ENT', 'General Medicine']],
];

/** Where to look next when a specialty has no doctor to offer. */
const RELATED: Record<string, string[]> = {
  'General Medicine': ['Pulmonology', 'Endocrinology', 'Cardiology'],
  Cardiology: ['General Medicine', 'Pulmonology'],
  Paediatrics: ['General Medicine', 'ENT'],
  'Obstetrics and Gynaecology': ['Endocrinology', 'General Medicine'],
  Orthopaedics: ['Neurology', 'General Medicine'],
  Dermatology: ['General Medicine', 'Endocrinology'],
  ENT: ['Pulmonology', 'General Medicine'],
  Endocrinology: ['General Medicine', 'Obstetrics and Gynaecology'],
  Neurology: ['General Medicine', 'Orthopaedics'],
  Pulmonology: ['General Medicine', 'ENT', 'Cardiology'],
};

const FALLBACK = 'General Medicine';
/** Shorter beginnings of a word, such as "he", fit too many symptoms to be useful. */
const MIN_PREFIX = 3;
/** A misspelt word is still recognised by this many correct first letters. */
const TYPO_PREFIX = 4;

/** Lower-case words, without punctuation. Letters of every script are kept. */
export function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

const PHRASES = TERMS.flatMap(([words, specialties]) =>
  words.split(', ').map((phrase) => ({ phrase: wordsOf(phrase), specialties })),
);

function isSameWord(typed: string, word: string): boolean {
  return typed === word || typed === `${word}s` || typed === `${word}es`;
}

/** Whether the text holds the whole phrase, as "bad back pain at night" holds "back pain". */
function contains(typed: string[], phrase: string[]): boolean {
  return typed.some((_, start) =>
    phrase.every((word, index) => isSameWord(typed[start + index] ?? '', word)),
  );
}

/** Whether every typed word begins a word of the phrase, as "ches" and "pain" do "chest pain". */
function begins(typed: string[], phrase: string[]): boolean {
  return typed.every(
    (part) => part.length >= MIN_PREFIX && phrase.some((word) => word.startsWith(part)),
  );
}

/** The specialties for the symptoms or everyday words in the text, most likely first. */
export function specialtiesForTerms(typed: string[]): string[] {
  if (typed.length === 0) return [];
  const exact = PHRASES.filter(({ phrase }) => contains(typed, phrase));
  // Half-typed words only count when nothing fits fully.
  const found = exact.length ? exact : PHRASES.filter(({ phrase }) => begins(typed, phrase));
  // First every phrase's most likely specialty, then every second one, and so on.
  const ranked = found.flatMap(({ specialties }) =>
    specialties.map((specialty, rank) => ({ specialty, rank })),
  );
  ranked.sort((a, b) => a.rank - b.rank);
  return [...new Set(ranked.map(({ specialty }) => specialty))];
}

/** Specialties to suggest when a search for this text, or for this specialty, finds nobody. */
export function relatedSpecialties(
  typed: string[],
  chosen: string | undefined,
  all: string[],
): string[] {
  const close = (word: string) =>
    typed.some(
      (part) =>
        part.length >= TYPO_PREFIX && word.startsWith(part.slice(0, TYPO_PREFIX).toLowerCase()),
    );
  const misspelt = [
    ...all.filter((specialty) => wordsOf(specialty).some(close)),
    ...PHRASES.filter(({ phrase }) => phrase.some(close)).flatMap(({ specialties }) => specialties),
  ];
  const meant = [...(chosen ? [chosen] : []), ...specialtiesForTerms(typed), ...misspelt];
  const related = meant.flatMap((specialty) => RELATED[specialty] ?? []);
  const others = [FALLBACK, ...(RELATED[FALLBACK] ?? [])];
  return [...new Set([...meant, ...related, ...others])].filter((item) => all.includes(item));
}
