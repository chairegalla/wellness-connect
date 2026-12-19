const ADULT_AGE = 18;
const OLDEST_AGE = 130;

/** The date `years` years ago in India, as an ISO date. */
function yearsAgo(years: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  return `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
}

/** Whether someone born on this ISO date is 18 or older today. */
export function isAdult(dateOfBirth: string): boolean {
  return dateOfBirth <= yearsAgo(ADULT_AGE);
}

/** Whether an ISO date can be the birth date of someone alive. */
export function isBirthDate(date: string): boolean {
  return date <= yearsAgo(0) && date >= yearsAgo(OLDEST_AGE);
}
