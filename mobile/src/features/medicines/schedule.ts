import type { Dose, Medication } from '@wellness/contracts';
import { addDays, hospitalDay, hospitalTime } from '@/lib/dates';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** A reminder that nobody answers for this long counts as missed. Taking it later still counts. */
export const MISSED_AFTER_MS = 4 * 60 * MINUTE_MS;
/** How many days, with today, the API keeps showing. */
const HISTORY_DAYS = 30;
/** From this many days of supply on, the patient should order more. */
const LOW_SUPPLY_DAYS = 3;

export type Course = Pick<Medication, 'doseTimes' | 'startDate' | 'endDate'>;
export type DoseStatus = Dose['status'];

/** When this medicine is due, as times in milliseconds: `from` is included and `to` is not. */
export function doseTimesBetween(
  { doseTimes, startDate, endDate }: Course,
  from: number,
  to: number,
): number[] {
  const firstDay = hospitalDay(new Date(from));
  const lastDay = hospitalDay(new Date(to));
  const end = endDate && endDate < lastDay ? endDate : lastDay;
  const times: number[] = [];
  for (let day = startDate > firstDay ? startDate : firstDay; day <= end; day = addDays(day, 1)) {
    for (const time of doseTimes) {
      const due = hospitalTime(day, time);
      if (due >= from && due < to) times.push(due);
    }
  }
  return times.sort((a, b) => a - b);
}

/** All of today at the hospital. */
export function today(now: number): { from: number; to: number } {
  const from = hospitalTime(hospitalDay(new Date(now)), '00:00');
  return { from, to: from + DAY_MS };
}

/** The same for two phones that log the same dose: the API works to the minute as well. */
export function doseKey(medicationId: string, scheduledAt: number | string): string {
  const time = typeof scheduledAt === 'string' ? Date.parse(scheduledAt) : scheduledAt;
  return `${medicationId}|${Math.floor(time / MINUTE_MS)}`;
}

const STRENGTH: Record<DoseStatus, number> = { missed: 0, skipped: 1, taken: 2 };

/** As the API decides it: taken wins over skipped, and skipped over missed. */
export function isStronger(status: DoseStatus, than: DoseStatus | undefined): boolean {
  return than === undefined || STRENGTH[status] > STRENGTH[than];
}

/** How each dose stands, from everything that is known about it. */
export function statusByDose(doses: Pick<Dose, 'medicationId' | 'scheduledAt' | 'status'>[]) {
  const statuses = new Map<string, DoseStatus>();
  for (const { medicationId, scheduledAt, status } of doses) {
    const key = doseKey(medicationId, scheduledAt);
    if (isStronger(status, statuses.get(key))) statuses.set(key, status);
  }
  return statuses;
}

/** The strongest answer to each dose, for example of the API and of this phone. */
export function mergeStatuses(...sources: Map<string, DoseStatus>[]): Map<string, DoseStatus> {
  const merged = new Map<string, DoseStatus>();
  for (const [key, status] of sources.flatMap((source) => [...source])) {
    if (isStronger(status, merged.get(key))) merged.set(key, status);
  }
  return merged;
}

/** Null when the supply is not tracked, or when the medicine is only taken when needed. */
export function daysOfSupply({
  doseTimes,
  unitsPerDose,
  unitsRemaining,
}: Pick<Medication, 'doseTimes' | 'unitsPerDose' | 'unitsRemaining'>): number | null {
  const perDay = (unitsPerDose ?? 0) * doseTimes.length;
  return unitsRemaining === null || perDay === 0 ? null : unitsRemaining / perDay;
}

/**
 * When the supply falls to 3 days, if every dose is taken from now on: `now` when it already has,
 * and null when that never happens or is too far ahead to say.
 */
export function lowSupplyAt(
  medicine: Medication,
  statuses: Map<string, DoseStatus>,
  now: number,
): number | null {
  const days = daysOfSupply(medicine);
  if (days === null) return null;
  const { id, unitsPerDose, unitsRemaining, doseTimes } = medicine;
  const perDose = unitsPerDose!;
  // Today's doses count until they are taken, also when their time has passed.
  const due = doseTimesBetween(medicine, today(now).from, now + 366 * DAY_MS).filter((time) => {
    const status = statuses.get(doseKey(id, time));
    return status === undefined && time > now - MISSED_AFTER_MS;
  });
  // Enough for the rest of the course: nothing has to be ordered.
  if (due.length * perDose <= unitsRemaining!) return null;
  const dosesBefore = Math.ceil(unitsRemaining! / perDose - LOW_SUPPLY_DAYS * doseTimes.length);
  return dosesBefore <= 0 ? now : Math.max(now, due[dosesBefore - 1]!);
}

export type Adherence = {
  taken: number;
  /** All reminders that were answered or missed. */
  total: number;
  percent: number;
  /** The last 30 days, oldest first. */
  days: { day: string; taken: number; total: number }[];
};

/** Null as long as there is nothing to count. */
export function adherenceOf(
  medicationId: string,
  statuses: Map<string, DoseStatus>,
  now: number,
): Adherence | null {
  const lastDay = hospitalDay(new Date(now));
  const days = Array.from({ length: HISTORY_DAYS }, (_, index) => ({
    day: addDays(lastDay, index - HISTORY_DAYS + 1),
    taken: 0,
    total: 0,
  }));
  const byDay = new Map(days.map((entry) => [entry.day, entry]));
  for (const [key, status] of statuses) {
    const [id, minute] = key.split('|');
    if (id !== medicationId) continue;
    const entry = byDay.get(hospitalDay(new Date(Number(minute) * MINUTE_MS)));
    if (!entry) continue;
    entry.total += 1;
    if (status === 'taken') entry.taken += 1;
  }
  const total = days.reduce((sum, entry) => sum + entry.total, 0);
  const taken = days.reduce((sum, entry) => sum + entry.taken, 0);
  return total === 0 ? null : { taken, total, percent: Math.round((taken / total) * 100), days };
}
