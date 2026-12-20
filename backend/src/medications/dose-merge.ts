import type { DoseStatus } from '../generated/prisma/enums.js';

export interface Dose {
  medicationId: string;
  scheduledAt: Date;
  status: DoseStatus;
  /** When the patient answered the reminder, by their phone's clock. */
  recordedAt: Date;
}

const WEIGHT: Record<DoseStatus, number> = { TAKEN: 2, SKIPPED: 1, MISSED: 0 };

export const doseKey = ({
  medicationId,
  scheduledAt,
}: Pick<Dose, 'medicationId' | 'scheduledAt'>) => `${medicationId} ${scheduledAt.getTime()}`;

/**
 * Which of two logs of the same dose counts. Taken wins over skipped, and skipped over missed:
 * thinking that a dose was not taken when it was can lead to a second one. The order in which
 * phones come online makes no difference. Between two that say the same, the earlier one counts.
 */
export function winner(a: Dose, b: Dose): Dose {
  const difference = WEIGHT[a.status] - WEIGHT[b.status];
  if (difference !== 0) return difference > 0 ? a : b;
  return b.recordedAt < a.recordedAt ? b : a;
}

export interface MergedDoses {
  /** How each dose that was sent now stands. */
  current: Dose[];
  /** The ones to save: not known yet, or different from what is saved. */
  toCreate: Dose[];
  toUpdate: Dose[];
  /** Taken now but not before, so that each counts once in the supply. */
  newlyTaken: Dose[];
}

export function mergeDoses(saved: Dose[], sent: Dose[]): MergedDoses {
  const before = new Map(saved.map((dose) => [doseKey(dose), dose]));
  const after = new Map<string, Dose>();
  for (const dose of sent) {
    const key = doseKey(dose);
    const known = after.get(key) ?? before.get(key);
    after.set(key, known ? winner(known, dose) : dose);
  }
  const current = [...after.values()];
  return {
    current,
    toCreate: current.filter((dose) => !before.has(doseKey(dose))),
    // The saved one itself is still there when it won.
    toUpdate: current.filter((dose) => {
      const known = before.get(doseKey(dose));
      return known !== undefined && known !== dose;
    }),
    newlyTaken: current.filter(
      (dose) => dose.status === 'TAKEN' && before.get(doseKey(dose))?.status !== 'TAKEN',
    ),
  };
}
