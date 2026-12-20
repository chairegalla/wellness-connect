const IST_OFFSET_MS = 330 * 60_000;

export const DAY_MS = 24 * 60 * 60_000;

/** The calendar day in India at this moment, as an ISO date. */
export function indianDate(time: number): string {
  return new Date(time + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** When the calendar day that this moment falls on began in India, which has no summer time. */
export function startOfIndianDay(time: number): number {
  return Math.floor((time + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}
