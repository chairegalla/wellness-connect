import type { HisAppointmentStatus } from '../integrations/ports/scheduling.port.js';

const MINUTE_MS = 60_000;

/** The moments of a video consultation that count, from its start time. */
export function videoTimes(startsAt: string | Date) {
  const start = new Date(startsAt).getTime();
  const after = (minutes: number) => new Date(start + minutes * MINUTE_MS);
  return {
    /** Both can join from here until `closesAt`. */
    opensAt: after(-10),
    /** A doctor who has not joined by now has missed it. */
    doctorDueAt: after(15),
    closesAt: after(30),
    /** A call that is still going on ends. */
    roomExpiresAt: after(90),
  };
}

/** Whether the appointment may still take place, as far as the hospital system knows. */
export function isLive(status: HisAppointmentStatus): boolean {
  return status === 'booked' || status === 'checked-in' || status === 'in-consultation';
}
