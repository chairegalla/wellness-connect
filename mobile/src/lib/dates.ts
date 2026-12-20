import i18n, { type TFunction } from 'i18next';

// The hospital's own time, wherever the phone is.
const HOSPITAL_TIME_ZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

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

/** The ISO date at the hospital at this moment. */
export function hospitalDay(moment: string | Date): string {
  return new Date(new Date(moment).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function formatTime(isoDateTime: string): string {
  return format(new Date(isoDateTime), { timeStyle: 'short', timeZone: HOSPITAL_TIME_ZONE });
}

/** An ISO date that many days later. */
export function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(isoDate) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The moment, in milliseconds, when it is HH:MM at the hospital on an ISO date. */
export function hospitalTime(isoDate: string, time: string): number {
  return Date.parse(`${isoDate}T${time}:00Z`) - IST_OFFSET_MS;
}

/** A time of any day: 20:00 becomes 8:00 pm. */
export function formatClock(time: string): string {
  return format(new Date(`2000-01-01T${time}:00Z`), { timeStyle: 'short', timeZone: 'UTC' });
}

/** Today, Tomorrow, or a day such as "Mon, 21 Dec". */
export function formatSlotDay(t: TFunction, isoDateTime: string, now = new Date()): string {
  const day = hospitalDay(isoDateTime);
  if (day === hospitalDay(now)) return t('common.today');
  if (day === hospitalDay(new Date(now.getTime() + DAY_MS))) return t('common.tomorrow');
  return format(new Date(isoDateTime), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: HOSPITAL_TIME_ZONE,
  });
}

export function formatSlotTime(t: TFunction, isoDateTime: string): string {
  return `${formatSlotDay(t, isoDateTime)}, ${formatTime(isoDateTime)}`;
}

/** Full years since an ISO date, by the date at the hospital. */
export function ageOf(isoDate: string, now = new Date()): number {
  const today = hospitalDay(now);
  const years = Number(today.slice(0, 4)) - Number(isoDate.slice(0, 4));
  return today.slice(5) < isoDate.slice(5) ? years - 1 : years;
}
