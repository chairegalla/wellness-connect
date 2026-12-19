import type { DoctorProfile } from '@wellness/contracts';
import { hospitalDay } from '@/lib/dates';

type Slot = DoctorProfile['slots'][number];
type Session = Pick<Slot, 'branchId' | 'mode'> & { slots: Slot[] };

/** The days that have a free slot, each with the first one, in time order. */
export function daysWithSlots(slots: Slot[]): { day: string; first: Slot }[] {
  const days = new Map<string, Slot>();
  for (const slot of slots) {
    const day = hospitalDay(slot.startsAt);
    if (!days.has(day)) days.set(day, slot);
  }
  return [...days].map(([day, first]) => ({ day, first }));
}

/** The slots of one day, split by branch and consultation type. */
export function sessionsOn(day: string, slots: Slot[]): Session[] {
  const sessions = new Map<string, Session>();
  for (const slot of slots) {
    if (hospitalDay(slot.startsAt) !== day) continue;
    const { branchId, mode } = slot;
    const key = `${branchId} ${mode}`;
    const session = sessions.get(key) ?? { branchId, mode, slots: [] };
    session.slots.push(slot);
    sessions.set(key, session);
  }
  return [...sessions.values()];
}
