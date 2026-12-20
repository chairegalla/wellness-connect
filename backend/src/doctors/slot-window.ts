import { DAY_MS, startOfIndianDay } from '../config/india-time.js';

const SLOT_DAYS = 14;

/** The time that can be booked: from now until the end of the 14th day after today, in India. */
export function slotWindow(): { from: string; to: string } {
  const now = Date.now();
  return {
    from: new Date(now).toISOString(),
    to: new Date(startOfIndianDay(now) + (SLOT_DAYS + 1) * DAY_MS).toISOString(),
  };
}
