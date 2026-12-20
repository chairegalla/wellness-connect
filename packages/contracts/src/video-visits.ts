import { z } from 'zod';
import { appointmentSchema, type Reschedule } from './appointments';
import { RELATIONSHIPS } from './family';

/*
 * Video consultations: appointments with `mode: 'video'`. For the app, about the person in the
 * `X-Profile-Id` header:
 *
 * GET  /v1/video-visits/:appointmentId                       VideoVisit
 * POST /v1/video-visits/:appointmentId/consent               TelemedicineConsent -> VideoVisit
 * POST /v1/video-visits/:appointmentId/join                  no body -> JoinedVisit
 * POST /v1/appointments/:appointmentId/in-person             ChangeToInPerson -> ChangedToInPerson
 *
 * How to join: show the not-for-emergencies notice with the `emergencyPhone` of the app
 * configuration, then the consent if `hasConsented` is false, then the device check, and ask for
 * the token last. A new token can be had any number of times until `closesAt`, for example after
 * the app was restarted. A connection that drops for a moment needs none. The room ends when the
 * doctor has saved the notes, and at the latest 90 minutes after the start.
 *
 * When the patient does not agree to the consent: offer .../cancel, which works until 2 hours before
 * the start as always (TOO_LATE_TO_CHANGE), or .../in-person with a free in-person slot of the same
 * doctor. The second works until `closesAt` as long as nobody has agreed, and refunds the video fee.
 *
 * When the state is `missed-by-doctor`: offer .../reschedule, .../in-person, or .../cancel, which
 * refunds in full. There is no deadline. The appointment stays in `upcoming` until then.
 *
 * Errors: VISIT_NOT_FOUND (404: not a video consultation), APPOINTMENT_NOT_FOUND (404),
 * CONSENT_REQUIRED (409, with `currentVersions.telemedicine`: not agreed yet, or to an old text),
 * JOIN_TOO_EARLY (409, with `opensAt`), VISIT_OVER and DOCTOR_MISSED_VISIT (409), and for
 * .../in-person those of .../reschedule.
 *
 * For the doctor's web page, which the hospital system opens with the link
 * `<DOCTOR_VISIT_URL>#<visitId>.<key>`. Send the key in the `X-Doctor-Key` header, and nowhere else:
 *
 * GET  /v1/doctor-visits/:visitId                            DoctorVisit
 * POST /v1/doctor-visits/:visitId/join                       no body -> DoctorJoined
 * POST /v1/doctor-visits/:visitId/identity                   no body -> DoctorVisit
 * POST /v1/doctor-visits/:visitId/outcome                    ConsultationOutcome -> DoctorVisit
 *
 * Saving the outcome ends the call for both. It is possible once, until 24 hours after the start.
 *
 * Errors: VISIT_NOT_FOUND (404: wrong, replaced or old link), JOIN_TOO_EARLY, VISIT_OVER,
 * DOCTOR_MISSED_VISIT, CALL_NOT_STARTED (409: one of the two has not joined the call yet),
 * IDENTITY_NOT_CONFIRMED (409: with medicines only) and OUTCOME_SAVED (409).
 *
 * Notifications open `/appointment?id=` when the doctor did not join, and `/prescription?id=` or
 * `/visit?id=` when the doctor has saved the outcome.
 */

const isoTime = z.iso.datetime({ offset: true });

export const videoVisitSchema = z.object({
  appointmentId: z.string(),
  /** `early`: show `opensAt`. `over` is also the state of one that was cancelled or not attended. */
  state: z.enum(['early', 'open', 'missed-by-doctor', 'over']),
  /** Patients can join between these two moments. */
  opensAt: isoTime,
  closesAt: isoTime,
  /** Of the consent text to show. Send it back with the consent. */
  consentVersion: z.string(),
  /** Whether this account has agreed to this consultation. */
  hasConsented: z.boolean(),
  /** The doctor's notes and prescription in the records. Null when there are none (yet). */
  visitId: z.string().nullable(),
  prescriptionId: z.string().nullable(),
});

/** Body of POST /v1/video-visits/:appointmentId/consent. */
export interface TelemedicineConsent {
  textVersion: string;
}

/** Comes with the error CONSENT_REQUIRED of a video consultation. */
export const telemedicineConsentRequiredSchema = z.object({
  currentVersions: z.object({ telemedicine: z.string() }),
});

/** Comes with the error JOIN_TOO_EARLY. */
export const joinTooEarlySchema = z.object({ opensAt: isoTime });

/** For the video SDK. Keep the token in memory only. */
export const joinedVisitSchema = z.object({
  roomUrl: z.url(),
  token: z.string(),
  /** Nobody can enter with the token after this. It does not end the call. */
  expiresAt: isoTime,
});

/** Body of POST /v1/appointments/:appointmentId/in-person: a slot of the same doctor. */
export type ChangeToInPerson = Reschedule;

/** The video fee is refunded in full, and the visit is paid at the branch. */
export const changedToInPersonSchema = z.object({
  appointment: appointmentSchema,
  /** Null when the hospital has not set a fee. */
  feeDuePaise: z.number().nullable(),
});

export const doctorVisitSchema = z.object({
  startsAt: isoTime,
  opensAt: isoTime,
  closesAt: isoTime,
  /** `cancelled`: also when the patient did not come. `over`: notes may still be missing. */
  state: z.enum(['early', 'open', 'missed', 'cancelled', 'over']),
  patient: z.object({
    name: z.string(),
    age: z.number(),
    gender: z.enum(['female', 'male', 'other']),
    hospitalId: z.string(),
  }),
  /** Who is present for a family member. Null when it is the patient, or nobody has joined yet. */
  accountHolder: z
    .object({
      name: z.string(),
      /** What the patient is to them: a parent joins for their `child`. */
      relationship: z.enum(RELATIONSHIPS),
    })
    .nullable(),
  isIdentityConfirmed: z.boolean(),
  isOutcomeSaved: z.boolean(),
});

/** The address that opens the call in the browser. It holds a secret token. */
export const doctorJoinedSchema = z.object({ url: z.url(), expiresAt: isoTime });

/** Body of POST /v1/doctor-visits/:visitId/outcome. */
export interface ConsultationOutcome {
  /** A text for the patient. */
  summary: string;
  /** The e-prescription. Leave it out when nothing is prescribed. */
  medicines?: {
    medicineName: string;
    ingredients?: string[];
    dose: string;
    frequency: string;
    timing?: ('morning' | 'afternoon' | 'evening' | 'night')[];
    durationDays?: number;
    instructions?: string;
    refillable?: boolean;
  }[];
}

export type VideoVisit = z.infer<typeof videoVisitSchema>;
export type JoinedVisit = z.infer<typeof joinedVisitSchema>;
export type ChangedToInPerson = z.infer<typeof changedToInPersonSchema>;
export type DoctorVisit = z.infer<typeof doctorVisitSchema>;
export type DoctorJoined = z.infer<typeof doctorJoinedSchema>;
