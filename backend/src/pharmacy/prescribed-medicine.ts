import type { Medicine } from '../integrations/ports/pharmacy.port.js';
import type { PrescriptionItem } from '../integrations/ports/records.port.js';

type Prescribed = Pick<PrescriptionItem, 'medicineName' | 'ingredients'>;
type Sold = Pick<Medicine, 'name' | 'genericName' | 'strength' | 'form'>;

/** Words and numbers in lower case. "2.5" stays one number, so that it never matches "5". */
const partsOf = (text: string): string[] =>
  text.toLowerCase().match(/\d+(?:\.\d+)?|\p{L}+/gu) ?? [];

/**
 * Whether a medicine in the catalog is the prescribed one. It must have the same ingredients, and
 * all that the doctor wrote must be in its name, strength or form. Its name may not say more than
 * that, apart from the form: "Metformin 500 mg SR" is not "Metformin 500 mg". When nothing is found
 * the patient can still search. The wrong medicine would be worse.
 */
export function isPrescribed({ medicineName, ingredients }: Prescribed, sold: Sold): boolean {
  if (!haveSameParts(ingredients.flatMap(partsOf), partsOf(sold.genericName))) return false;
  const prescribed = partsOf(medicineName);
  const name = partsOf(sold.name);
  const forms = partsOf(sold.form).flatMap((word) => [word, `${word}s`]);
  const known = [...name, ...partsOf(sold.strength), ...forms];
  return (
    prescribed.every((part) => known.includes(part)) &&
    name.every((part) => prescribed.includes(part) || forms.includes(part))
  );
}

/**
 * The packs needed for the whole course. Null when the prescription does not say how much that is,
 * for example for "when needed", or counts in something else than the pack.
 */
export function packsFor(
  { dose, timing, durationDays }: Pick<PrescriptionItem, 'dose' | 'timing' | 'durationDays'>,
  packSize: string,
): number | null {
  const taken = amountIn(dose);
  const pack = amountIn(packSize);
  if (!taken || taken.unit !== pack?.unit || !durationDays || timing.length === 0) return null;
  return Math.ceil((taken.count * timing.length * durationDays) / pack.count);
}

/** "15 tablets" is 15 of "tablet". */
function amountIn(text: string): { count: number; unit: string } | null {
  const [, count, unit] = /^\s*(\d+(?:\.\d+)?)\s*(\p{L}+)/u.exec(text) ?? [];
  if (!unit || !Number(count)) return null;
  return { count: Number(count), unit: unit.toLowerCase().replace(/s$/, '') };
}

function haveSameParts(a: string[], b: string[]): boolean {
  return a.length > 0 && a.every((part) => b.includes(part)) && b.every((part) => a.includes(part));
}
