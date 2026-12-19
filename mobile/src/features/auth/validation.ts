import { z } from 'zod';

const COUNTRY_CODE = '+91';
const ADULT_AGE = 18;
const OLDEST_AGE = 130;

/** Keeps the 10 digits of an Indian number that was typed, pasted or filled in by the phone. */
export function cleanMobile(input: string): string {
  const digits = input.replace(/\D/g, '');
  const local = digits.length > 10 ? digits.replace(/^(0091|91|0)/, '') : digits;
  return local.slice(0, 10);
}

/** Returns the number with its country code, or null if it is not an Indian mobile number. */
export function toFullMobile(digits: string): string | null {
  return /^[6-9]\d{9}$/.test(digits) ? `${COUNTRY_CODE}${digits}` : null;
}

/** +919876543210 becomes +91 98xxx x3210, enough to spot a typing mistake. */
export function maskMobile(mobile: string): string {
  const local = mobile.slice(COUNTRY_CODE.length);
  return `${COUNTRY_CODE} ${local.slice(0, 2)}xxx x${local.slice(-4)}`;
}

/** Adds the slashes while a date is typed: 09071988 becomes 09/07/1988. */
export function formatDateInput(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
}

/** Returns an ISO date, or null if it is not a real date written as DD/MM/YYYY. */
export function parseDate(input: string): string | null {
  const [, day, month, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input) ?? [];
  const iso = `${year}-${month}-${day}`;
  return z.iso.date().safeParse(iso).success ? iso : null;
}

/** The ISO date `years` years ago in India, which is 5 hours 30 minutes ahead of UTC all year. */
function yearsAgo(years: number, now: Date): string {
  const today = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  return `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
}

export function isAdult(isoDate: string, now = new Date()): boolean {
  return isoDate <= yearsAgo(ADULT_AGE, now);
}

// Messages are translation keys.
export const personSchema = z.object({
  fullName: z.string().trim().min(1, 'details.nameRequired').max(100, 'details.nameTooLong'),
  dateOfBirth: z.string().refine((value) => {
    const date = parseDate(value);
    const now = new Date();
    return date !== null && date >= yearsAgo(OLDEST_AGE, now) && date <= yearsAgo(0, now);
  }, 'details.dateInvalid'),
  gender: z.enum(['female', 'male', 'other'], 'details.genderRequired'),
  branchId: z.string().optional(),
});

/** For the account holder, who has to be an adult. */
export const detailsSchema = personSchema.extend({
  dateOfBirth: personSchema.shape.dateOfBirth.refine((value) => {
    const date = parseDate(value);
    // A date that is not real has its own message.
    return date === null || isAdult(date);
  }, 'details.under18'),
});
