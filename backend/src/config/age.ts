const ADULT_AGE = 18;
const OLDEST_AGE = 130;
const IST_OFFSET_MS = 330 * 60 * 1000;

/** The date `years` years ago in India, as an ISO date. */
function yearsAgo(years: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  return `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
}

/** How old someone born on this ISO date is today, in whole years. */
export function ageInYears(dateOfBirth: string): number {
  const today = yearsAgo(0);
  const years = Number(today.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  return today.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

/** Someone born on this ISO date, or before it, is 18 or older today. */
export const latestAdultBirthDate = (): string => yearsAgo(ADULT_AGE);

/** Midnight in India at the start of the 18th birthday. 29 February counts as 1 March. */
export function eighteenthBirthday(dateOfBirth: Date): Date {
  const date = new Date(dateOfBirth);
  date.setUTCFullYear(date.getUTCFullYear() + ADULT_AGE);
  return new Date(date.getTime() - IST_OFFSET_MS);
}

/** Whether someone born on this ISO date is 18 or older today. */
export function isAdult(dateOfBirth: string): boolean {
  return dateOfBirth <= latestAdultBirthDate();
}

/** Whether an ISO date can be the birth date of someone alive. */
export function isBirthDate(date: string): boolean {
  return date <= yearsAgo(0) && date >= yearsAgo(OLDEST_AGE);
}
