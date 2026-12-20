export interface CheckedMedicine {
  name: string;
  /** The generic names, if they are known. */
  ingredients: string[];
}

/** Words on a pack that say nothing about what is in it. */
const PACK_WORDS = new Set(
  (
    'mg mcg g ml iu tab tablet cap capsule syrup suspension oral injection inj cream ointment gel ' +
    'lotion drop inhaler spray powder sachet solution'
  ).split(' '),
);

/** The words that name a medicine or an allergy: "Amoxicillin 500 mg Capsules" is "amoxicillin". */
export function nameWords(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((word) => word && !/\p{N}/u.test(word))
    .map((word) => (word.length > 3 ? word.replace(/s$/, '') : word))
    .filter((word) => !PACK_WORDS.has(word));
}

/**
 * The allergies that one of the medicine's ingredients, or its name, matches. Upper and lower case
 * do not matter. It compares names only: it does not know that amoxicillin is a penicillin.
 */
export function matchingAllergies(
  { name, ingredients }: CheckedMedicine,
  allergies: string[],
): string[] {
  const parts = [name, ...ingredients]
    // "Amoxicillin + Clavulanic acid" are two.
    .flatMap((text) => [text, ...text.split(/[+/,&]|\band\b/i)])
    .map(nameWords);
  return allergies.filter((allergy) => {
    const words = nameWords(allergy);
    // An allergy is free text, so either may be the longer one: "rash from aspirin".
    return parts.some((part) => contains(part, words) || contains(words, part));
  });
}

/** Whether these words appear in the text next to each other. */
function contains(text: string[], words: string[]): boolean {
  if (words.length === 0) return false;
  return text.some((_word, start) => words.every((word, index) => text[start + index] === word));
}
