import { z } from 'zod';
import { branchSchema } from './branches';
import { consultationModeSchema, slotSchema, type ConsultationMode } from './doctors';

export const appointmentSchema = z.object({
  /** The booking ID shown to the patient. */
  appointmentId: z.string(),
  status: z.enum(['confirmed', 'checked-in', 'completed', 'cancelled', 'no-show']),
  /** The patient's place in the queue. Null unless checked in at a branch that gives numbers. */
  queueNumber: z.number().nullable(),
  mode: consultationModeSchema,
  startsAt: z.iso.datetime({ offset: true }),
  endsAt: z.iso.datetime({ offset: true }),
  /** Null when the doctor is no longer at the hospital. */
  doctor: z.object({ doctorId: z.string(), name: z.string(), specialty: z.string() }).nullable(),
  /** Null when the branch is no longer listed. */
  branch: branchSchema
    .pick({ branchId: true, name: true, city: true, address: true, phone: true })
    .nullable(),
  /** What is being paid back for a cancelled appointment. Null when nothing is. */
  refund: z
    .object({ amountPaise: z.number(), status: z.enum(['started', 'processed', 'failed']) })
    .nullable(),
  /**
   * Set when the hospital itself cancelled it, or moved it and the patient has not accepted the new
   * time yet. Until then the patient can cancel it at any time before the start.
   */
  hospitalChange: z
    .object({
      kind: z.enum(['cancelled', 'moved']),
      reason: z.enum(['doctor-unavailable', 'branch-closed', 'other']),
    })
    .nullable(),
});

/** Response of GET /v1/appointments: upcoming ones soonest first, past ones latest first. */
export const appointmentListSchema = z.object({
  upcoming: z.array(appointmentSchema),
  past: z.array(appointmentSchema),
});

/** Response of POST /v1/appointments. */
export const bookingSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('booked'),
    appointment: appointmentSchema,
    /** What to pay at the branch. Null when the hospital has not set a fee. */
    feeDuePaise: z.number().nullable(),
  }),
  /** The slot is reserved, and is only booked once this amount is paid. */
  z.object({
    status: z.literal('awaiting-payment'),
    holdId: z.string(),
    amountPaise: z.number(),
    expiresAt: z.iso.datetime({ offset: true }),
  }),
]);

/** Comes with the error SLOT_TAKEN: the doctor's next free times at the same branch, same type. */
export const slotTakenSchema = z.object({ nextSlots: z.array(slotSchema) });

/**
 * Comes with two errors. BOOKING_LIMIT_REACHED: this person has `limit` upcoming appointments, all
 * of them in `appointments`. DOCTOR_DAY_LIMIT_REACHED, also when moving an appointment: they have
 * `limit` with this doctor on that day. Slots waiting for their payment count too.
 */
export const limitReachedSchema = z.object({
  limit: z.number(),
  appointments: z.array(appointmentSchema),
  heldSlots: z.number(),
});

/** Body of POST /v1/appointments. */
export interface NewBooking {
  doctorId: string;
  branchId: string;
  mode: ConsultationMode;
  slotId: string;
  /**
   * For a visit in person: `now` holds the slot until it is paid for, and `at-branch`, the
   * default, books it at once. A video consultation is always paid for first.
   */
  payment?: 'now' | 'at-branch';
}

/**
 * Body of POST /v1/appointments/:appointmentId/reschedule. The doctor and the consultation type
 * stay the same. This and .../cancel, which has no body, answer with the `Appointment`.
 */
export type Reschedule = Pick<NewBooking, 'branchId' | 'slotId'>;

/**
 * Body of POST /v1/appointments/:appointmentId/accept, for one that the hospital moved: the time
 * the patient has seen. Answers with the `Appointment`, or with the error APPOINTMENT_CHANGED when
 * the hospital has changed it again meanwhile.
 */
export type AcceptMove = Pick<Appointment, 'startsAt'>;

/**
 * Response of GET /v1/appointments/:appointmentId/alternatives: free times of the same type with
 * the same doctor, and the next one of other doctors of the specialty. The same branch comes first.
 */
export const alternativesSchema = z.object({
  sameDoctor: z.array(slotSchema),
  otherDoctors: z.array(
    z.object({
      doctor: z.object({ doctorId: z.string(), name: z.string(), specialty: z.string() }),
      nextSlot: slotSchema,
    }),
  ),
});

/** Comes with the error TOO_LATE_TO_CHANGE, less than 2 hours before the start. */
export const tooLateSchema = z.object({ branchPhone: z.string().nullable() });

export type Appointment = z.infer<typeof appointmentSchema>;
export type Alternatives = z.infer<typeof alternativesSchema>;
export type AppointmentList = z.infer<typeof appointmentListSchema>;
export type Booking = z.infer<typeof bookingSchema>;
