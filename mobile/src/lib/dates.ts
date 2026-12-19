import i18n from 'i18next';

// The hospital's own time, wherever the phone is.
const HOSPITAL_TIME_ZONE = 'Asia/Kolkata';

function format(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(`${i18n.language}-IN`, options).format(date);
}

/** A date without a time, such as a date of birth: 1988-07-09 becomes 9 July 1988. */
export function formatDate(isoDate: string): string {
  return format(new Date(`${isoDate}T00:00:00Z`), { dateStyle: 'long', timeZone: 'UTC' });
}

export function formatDayOf(isoDateTime: string): string {
  return format(new Date(isoDateTime), { dateStyle: 'medium', timeZone: HOSPITAL_TIME_ZONE });
}

export function formatDateTime(isoDateTime: string): string {
  return format(new Date(isoDateTime), {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: HOSPITAL_TIME_ZONE,
  });
}

/** Full years since an ISO date, by the date at the hospital. */
export function ageOf(isoDate: string, now = new Date()): number {
  const today = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const years = Number(today.slice(0, 4)) - Number(isoDate.slice(0, 4));
  return today.slice(5) < isoDate.slice(5) ? years - 1 : years;
}
