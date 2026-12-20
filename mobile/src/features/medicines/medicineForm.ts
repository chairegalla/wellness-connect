import type { Medication, MedicationFields } from '@wellness/contracts';
import type { TFunction } from 'i18next';
import { z } from 'zod';
import { parseDate } from '@/features/auth/validation';
import { hospitalDay } from '@/lib/dates';

export const MAX_TIMES = 12;

/** A number above zero with up to 2 decimals, or nothing. Half a tablet is "0.5" or "0,5". */
const units = z
  .string()
  .refine((text) => !text.trim() || toUnits(text) !== null, 'editMedicine.numberInvalid');

// Messages are translation keys.
export const medicineSchema = z
  .object({
    name: z.string().trim().min(1, 'editMedicine.nameRequired').max(200, 'editMedicine.tooLong'),
    dosage: z.string().trim().min(1, 'editMedicine.doseRequired').max(100, 'editMedicine.tooLong'),
    doseTimes: z.array(z.string()),
    startDate: z.string().refine((text) => parseDate(text) !== null, 'editMedicine.dateInvalid'),
    endDate: z.string(),
    instructions: z.string().trim().max(500, 'editMedicine.tooLong'),
    unitsPerDose: units,
    unitsRemaining: units,
    remind: z.boolean(),
  })
  .superRefine(({ startDate, endDate, unitsPerDose, unitsRemaining }, context) => {
    const start = parseDate(startDate);
    const end = parseDate(endDate);
    if (endDate && (!end || (start && end < start))) {
      context.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: end ? 'editMedicine.endsTooEarly' : 'editMedicine.dateInvalid',
      });
    }
    if (unitsRemaining.trim() && !unitsPerDose.trim()) {
      context.addIssue({
        code: 'custom',
        path: ['unitsPerDose'],
        message: 'editMedicine.unitsPerDoseRequired',
      });
    }
  });

export type MedicineValues = z.infer<typeof medicineSchema>;

function toUnits(text: string): number | null {
  const value = text.trim().replace(',', '.');
  return /^\d{1,5}(\.\d{1,2})?$/.test(value) && Number(value) > 0 ? Number(value) : null;
}

const typedDate = (isoDate: string) => isoDate.split('-').reverse().join('/');

export function toValues(medicine: Medication | undefined, remind: boolean): MedicineValues {
  return {
    name: medicine?.name ?? '',
    dosage: medicine?.dosage ?? '',
    doseTimes: medicine?.doseTimes ?? ['08:00'],
    startDate: typedDate(medicine?.startDate ?? hospitalDay(new Date())),
    endDate: medicine?.endDate ? typedDate(medicine.endDate) : '',
    instructions: medicine?.instructions ?? '',
    unitsPerDose: medicine?.unitsPerDose?.toString() ?? '',
    // Nothing left is written as nothing, because a new count is what is needed then.
    unitsRemaining: medicine?.unitsRemaining ? String(medicine.unitsRemaining) : '',
    remind,
  };
}

/** How often that is, in the patient's words: the API keeps it as text. */
export function frequencyOf(t: TFunction, doseTimes: string[]): string {
  const preset = (['needed', 'once', 'twice'] as const)[doseTimes.length];
  return preset
    ? t(`editMedicine.presets.${preset}`)
    : t('medicines.timesADay', { times: doseTimes.length });
}

export function toFields(
  t: TFunction,
  values: MedicineValues,
  medicine?: Medication,
): MedicationFields {
  const doseTimes = [...new Set(values.doseTimes)].sort();
  // What the doctor wrote stays, as long as it is true.
  const isSameTimes = medicine && medicine.doseTimes.join() === doseTimes.join();
  return {
    name: values.name.trim(),
    dosage: values.dosage.trim(),
    frequency: isSameTimes ? medicine.frequency : frequencyOf(t, doseTimes),
    doseTimes,
    instructions: values.instructions.trim() || null,
    startDate: parseDate(values.startDate)!,
    endDate: parseDate(values.endDate),
    unitsPerDose: toUnits(values.unitsPerDose),
    // An empty supply that was left as it is stays empty, rather than no longer being tracked.
    unitsRemaining: toUnits(values.unitsRemaining) ?? (medicine?.unitsRemaining === 0 ? 0 : null),
  };
}

/** Only what is different: a supply that is sent counts as a new count by the patient. */
export function changedFields(
  fields: MedicationFields,
  medicine: Medication,
): Partial<MedicationFields> {
  return Object.fromEntries(
    Object.entries(fields).filter(
      ([name, value]) =>
        JSON.stringify(value) !== JSON.stringify(medicine[name as keyof MedicationFields]),
    ),
  );
}
