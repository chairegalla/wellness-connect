import type { IsoDate, IsoDateTime } from '../../ports/common.js';

/** India Standard Time is UTC+05:30 all year. */
const IST_OFFSET_MINUTES = 330;

/** A clock time in IST, for example `09:30`. */
export type ClockTime = `${number}:${number}`;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** The IST calendar day `offsetDays` from today, as a UTC-midnight Date used only for its parts. */
function istCalendarDay(now: Date, offsetDays: number): Date {
  const shifted = new Date(now.getTime() + IST_OFFSET_MINUTES * 60_000);
  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() + offsetDays),
  );
}

function formatDate(day: Date): IsoDate {
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
}

export function istDate(now: Date, offsetDays: number): IsoDate {
  return formatDate(istCalendarDay(now, offsetDays));
}

export function istDateTime(now: Date, offsetDays: number, time: ClockTime): IsoDateTime {
  return `${istDate(now, offsetDays)}T${time}:00+05:30`;
}

/** 0 is Sunday, 6 is Saturday. */
export function istWeekday(now: Date, offsetDays: number): number {
  return istCalendarDay(now, offsetDays).getUTCDay();
}

/** The first day at or after `fromOffset` whose weekday is in `weekdays`. */
export function nextDayOffset(now: Date, fromOffset: number, weekdays: readonly number[]): number {
  for (let offset = fromOffset; offset < fromOffset + 7; offset += 1) {
    if (weekdays.includes(istWeekday(now, offset))) return offset;
  }
  throw new Error(`No day in the next week matches weekdays ${weekdays.join(',')}`);
}

export function addMinutes(time: ClockTime, minutes: number): ClockTime {
  const [hours = 0, mins = 0] = time.split(':').map(Number);
  const total = hours * 60 + mins + minutes;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}` as ClockTime;
}

/** The date of birth of someone who turns `years` old `inDays` days from today. */
export function birthDateForAge(now: Date, years: number, inDays: number): IsoDate {
  const birthday = istCalendarDay(now, inDays);
  const month = birthday.getUTCMonth();
  // 29 February does not exist in most years; use 28 February instead.
  const day = month === 1 && birthday.getUTCDate() === 29 ? 28 : birthday.getUTCDate();
  return formatDate(new Date(Date.UTC(birthday.getUTCFullYear() - years, month, day)));
}
