import type { Medication } from '@wellness/contracts';
import type { TFunction } from 'i18next';
import type { Reminder } from './phoneReminders';
import type { Plan, QueuedDose } from './reminderStore';
import {
  doseKey,
  doseTimesBetween,
  lowSupplyAt,
  MISSED_AFTER_MS,
  type DoseStatus,
} from './schedule';

/** Reminders are set for this long. They are set again every time the app is opened. */
const AHEAD_MS = 60 * 24 * 60 * 60_000;

export const doseReminderId = (medicationId: string, time: number) =>
  `dose|${doseKey(medicationId, time)}`;

/** Reminders of this plan that nobody answered, so that they can be logged as missed. */
export function missedDoses(
  medicationId: string,
  plan: Plan,
  statuses: Map<string, DoseStatus>,
  now: number,
): QueuedDose[] {
  return doseTimesBetween(plan, plan.settledUntil, now - MISSED_AFTER_MS)
    .filter((time) => !statuses.has(doseKey(medicationId, time)))
    .map((time) => ({
      profileId: plan.profileId,
      medicationId,
      scheduledAt: new Date(time).toISOString(),
      status: 'missed',
      recordedAt: new Date(now).toISOString(),
    }));
}

/** How this phone goes on reminding of a medicine, after its missed doses have been logged. */
export function nextPlan(
  profileId: string,
  medicine: Medication,
  previous: Plan | undefined,
  statuses: Map<string, DoseStatus>,
  now: number,
): Plan {
  const { doseTimes, startDate, endDate } = medicine;
  const isSame =
    previous?.startDate === startDate &&
    previous.endDate === endDate &&
    previous.doseTimes.join() === doseTimes.join();
  const lowAt = lowSupplyAt(medicine, statuses, now);
  // A warning that has been given is not repeated until the patient has more again.
  const wasWarned =
    lowAt === now && typeof previous?.refillAt === 'number' && previous.refillAt <= now;
  return {
    profileId,
    doseTimes,
    startDate,
    endDate,
    // Nobody was reminded at the new times yet, so none of them can have been missed.
    settledUntil: isSame ? Math.max(previous.settledUntil, now - MISSED_AFTER_MS) : now,
    refillAt: wasWarned ? previous.refillAt : lowAt,
  };
}

type Planned = {
  name: string;
  medicine: Medication;
  plan: Plan;
  statuses: Map<string, DoseStatus>;
  /** The warning about the supply has been given already. */
  wasWarned: boolean;
};

/**
 * The next reminders of everyone on this phone, as far ahead as the phone allows. When it does not
 * allow all of them, the last one asks the patient to open the app, which sets the next ones.
 */
export function remindersFor(
  t: TFunction,
  planned: Planned[],
  now: number,
  limit: number,
): Reminder[] {
  const refills: Reminder[] = [];
  const doses: Reminder[] = [];
  for (const { name, medicine, plan, statuses, wasWarned } of planned) {
    const { id: medicationId } = medicine;
    const { profileId, refillAt } = plan;
    if (refillAt !== null && !wasWarned) {
      refills.push({
        id: `refill|${doseKey(medicationId, refillAt)}`,
        at: refillAt,
        title: t('medicines.refillTitle', { name }),
        body: t('medicines.refillBody', { medicine: medicine.name }),
        target: { kind: 'refill', profileId, medicationId },
      });
    }
    for (const time of doseTimesBetween(medicine, now, now + AHEAD_MS)) {
      if (statuses.has(doseKey(medicationId, time))) continue;
      doses.push({
        id: doseReminderId(medicationId, time),
        at: time,
        title: t('medicines.reminderTitle', { name, medicine: medicine.name }),
        body: medicine.dosage,
        target: {
          kind: 'dose',
          profileId,
          medicationId,
          scheduledAt: new Date(time).toISOString(),
        },
      });
    }
  }
  doses.sort((a, b) => a.at - b.at);
  const room = limit - refills.length;
  if (doses.length > room) {
    const last = doses[room - 1]!;
    doses.splice(room - 1, doses.length, {
      id: `renew|${last.at}`,
      at: last.at,
      title: t('medicines.renewTitle'),
      body: t('medicines.renewBody'),
      target: { kind: 'renew', profileId: last.target.profileId },
    });
  }
  return [...refills, ...doses];
}
