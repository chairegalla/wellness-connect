import { z } from 'zod';

/*
 * The medicines that the person in the `X-Profile-Id` header takes. Every account linked to the
 * person sees and changes the same list. Dates are Indian days, and dose times are Indian times.
 *
 * GET    /v1/medications                    Medication[]
 * POST   /v1/medications                    NewMedication -> Medication
 * POST   /v1/medications/from-prescription  PrescriptionImportRequest -> PrescriptionImport
 * PATCH  /v1/medications/:id                MedicationUpdate -> Medication
 * DELETE /v1/medications/:id                204, also when it was removed before
 * GET    /v1/medications/doses              Dose[], the last 30 days
 * POST   /v1/medications/doses              DoseBatch -> DoseSync
 *
 * Errors: ALLERGY_MATCH (409, see below), MEDICATION_NOT_FOUND (404), RECORD_NOT_FOUND (404, the
 * prescription), PRESCRIPTION_ENDED (409, the course of every medicine on it is over) and
 * MEDICATION_ID_USED (409, also for a medicine that was removed).
 */

export const medicationSchema = z.object({
  id: z.string(),
  name: z.string(),
  dosage: z.string(),
  /** As the patient reads it, for example "Twice a day". */
  frequency: z.string(),
  /** When to remind, as HH:MM in order. Empty for a medicine taken only when needed. */
  doseTimes: z.array(z.string()),
  instructions: z.string().nullable(),
  startDate: z.iso.date(),
  /** The last day. Null when there is no end. */
  endDate: z.iso.date().nullable(),
  /** As of today. To plan reminders ahead, use the two dates. */
  status: z.enum(['upcoming', 'active', 'ended']),
  source: z.enum(['prescription', 'manual']),
  prescriptionId: z.string().nullable(),
  /** How many units, such as tablets, are taken each time. Null when the supply is not tracked. */
  unitsPerDose: z.number().nullable(),
  /** The units left. The API subtracts each dose that was taken since the patient entered this. */
  unitsRemaining: z.number().nullable(),
  /** The patient saved it although it matches an allergy on the profile. */
  allergyConfirmed: z.boolean(),
});

/** Response of GET /v1/medications, oldest first. Includes the ones that have ended. */
export const medicationListSchema = z.array(medicationSchema);

/** Response of POST /v1/medications/from-prescription. */
export const prescriptionImportSchema = z.object({
  /** The prescription's medicines that are now on the list, also if they were there before. */
  medications: medicationListSchema,
  /** The names of those that were left out, because their course is over. */
  ended: z.array(z.string()),
});

/**
 * Comes with the error ALLERGY_MATCH: nothing was saved. Show the warning, and send the same
 * request with `confirmAllergyMatch: true` if the patient wants to go on.
 */
export const allergyMatchSchema = z.object({
  matches: z.array(
    z.object({
      /** The medicine. */
      name: z.string(),
      /** The allergies it matches, as they are written on the profile. */
      allergies: z.array(z.string()),
    }),
  ),
});

export const doseSchema = z.object({
  medicationId: z.string(),
  /** The time of the reminder. The API rounds it down to the minute. */
  scheduledAt: z.iso.datetime({ offset: true }),
  status: z.enum(['taken', 'skipped', 'missed']),
  /** When the patient answered the reminder, or for `missed`, when the phone gave up waiting. */
  recordedAt: z.iso.datetime({ offset: true }),
});

/** Response of GET /v1/medications/doses: what any linked account logged in the last 30 days. */
export const doseListSchema = z.array(doseSchema);

/**
 * Response of POST /v1/medications/doses. Once it has arrived, the phone can forget everything it
 * sent: the doses in `rejected` are never saved.
 */
export const doseSyncSchema = z.object({
  /**
   * How these doses now stand. This can differ from what was sent: if two phones logged the same
   * dose, taken wins over skipped, and skipped over missed.
   */
  doses: doseListSchema,
  rejected: z.array(
    z.object({
      medicationId: z.string(),
      scheduledAt: z.string(),
      /** `too-far-ahead`: more than a day from now, so the phone's clock must be wrong. */
      reason: z.enum(['medication-not-found', 'too-far-ahead']),
    }),
  ),
});

export type Medication = z.infer<typeof medicationSchema>;
export type PrescriptionImport = z.infer<typeof prescriptionImportSchema>;
export type AllergyMatch = z.infer<typeof allergyMatchSchema>;
export type Dose = z.infer<typeof doseSchema>;
export type DoseSync = z.infer<typeof doseSyncSchema>;

/** What the patient fills in. The optional fields can be left out or `null`. */
export interface MedicationFields {
  /** Up to 200 characters. */
  name: string;
  /** Up to 100 characters, as is `frequency`. */
  dosage: string;
  frequency: string;
  /** Up to 12 times, as HH:MM. */
  doseTimes: string[];
  /** Up to 500 characters. */
  instructions?: string | null;
  startDate: string;
  /** Not before `startDate`. */
  endDate?: string | null;
  /** Up to 2 decimals, for half tablets. The supply is only tracked when both are set. */
  unitsPerDose?: number | null;
  unitsRemaining?: number | null;
}

/** Body of POST /v1/medications. */
export interface NewMedication extends MedicationFields {
  /** A new UUID from the phone. Sending the same one again does not add the medicine twice. */
  id: string;
  confirmAllergyMatch?: boolean;
}

/** Body of PATCH /v1/medications/:id. Fields that are left out stay as they are. */
export type MedicationUpdate = Partial<MedicationFields> & { confirmAllergyMatch?: boolean };

/** Body of POST /v1/medications/from-prescription. Safe to repeat. */
export interface PrescriptionImportRequest {
  prescriptionId: string;
  confirmAllergyMatch?: boolean;
}

/** Body of POST /v1/medications/doses: 1 to 200 doses of this person. Safe to repeat. */
export interface DoseBatch {
  doses: Dose[];
}
