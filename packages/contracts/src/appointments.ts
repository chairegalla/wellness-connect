import { z } from 'zod';
import { branchSchema } from './branches';
import { consultationModeSchema, slotSchema, type ConsultationMode } from './doctors';

export const appointmentSchema = z.object({
  /** The booking ID shown to the patient. */
  appointmentId: z.string(),
  status: z.enum(['confirmed', 'checked-in', 'completed', 'cancelled', 'no-show']),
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

/** Body of POST /v1/appointments. */
export interface NewBooking {
  doctorId: string;
  branchId: string;
  mode: ConsultationMode;
  slotId: string;
}

/**
 * Body of POST /v1/appointments/:appointmentId/reschedule. The doctor and the consultation type
 * stay the same. This and .../cancel, which has no body, answer with the `Appointment`.
 */
export type Reschedule = Pick<NewBooking, 'branchId' | 'slotId'>;

/** Comes with the error TOO_LATE_TO_CHANGE, less than 2 hours before the start. */
export const tooLateSchema = z.object({ branchPhone: z.string().nullable() });

export type Appointment = z.infer<typeof appointmentSchema>;
export type AppointmentList = z.infer<typeof appointmentListSchema>;
export type Booking = z.infer<typeof bookingSchema>;
