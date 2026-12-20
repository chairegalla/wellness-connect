/** Patients can move or cancel an appointment, with a full refund, until this long before it. */
const CHANGE_CUTOFF_MS = 2 * 60 * 60_000;

export function isInTimeToChange(startsAt: string, now: number): boolean {
  return Date.parse(startsAt) - now >= CHANGE_CUTOFF_MS;
}
