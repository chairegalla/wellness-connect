import { z } from 'zod';
import { create } from 'zustand';
import { readSecure, writeSecure } from '@/lib/secureStorage';
import { useSessionStore } from '@/store/session';
import { doseKey, isStronger } from './schedule';

const KEY = 'medicine-reminders';

const queuedDoseSchema = z.object({
  profileId: z.string(),
  medicationId: z.string(),
  scheduledAt: z.string(),
  status: z.enum(['taken', 'skipped', 'missed']),
  recordedAt: z.string(),
});

const planSchema = z.object({
  profileId: z.string(),
  doseTimes: z.array(z.string()),
  startDate: z.string(),
  endDate: z.string().nullable(),
  /** Every reminder before this moment has been answered or logged as missed. */
  settledUntil: z.number(),
  /** When this phone warns, or has warned, that the supply runs low. Null when it does not. */
  refillAt: z.number().nullable(),
});

const storedSchema = z.object({
  queue: z.array(queuedDoseSchema),
  plans: z.record(z.string(), planSchema),
  choices: z.record(z.string(), z.boolean()),
});
type Stored = z.infer<typeof storedSchema>;

/** An answer that the API may not have yet. */
export type QueuedDose = z.infer<typeof queuedDoseSchema>;
/** What this phone has set reminders for. It needs no names: the phone's own reminders have them. */
export type Plan = z.infer<typeof planSchema>;

type ReminderState = Stored & {
  isLoaded: boolean;
  /** Reads what was saved. Does nothing when that has been done. */
  load: () => Promise<void>;
  /** Saves what changed. What is saved is encrypted, and goes away with the session. */
  save: (changes: Partial<Stored>) => Promise<void>;
  log: (doses: QueuedDose[]) => Promise<void>;
  /** Whether this phone reminds of a medicine. */
  choose: (medicationIds: string[], isOn: boolean) => Promise<void>;
};

const EMPTY: Stored = { queue: [], plans: {}, choices: {} };

export const useReminderStore = create<ReminderState>()((set, get) => ({
  ...EMPTY,
  isLoaded: false,

  load: async () => {
    if (get().isLoaded) return;
    const saved = await readSecure(KEY, storedSchema).catch(() => null);
    if (!get().isLoaded) set({ ...(saved ?? EMPTY), isLoaded: true });
  },

  save: async (changes) => {
    set(changes);
    const { queue, plans, choices } = get();
    // Without it, reminders still work until the app is closed.
    await writeSecure(KEY, { queue, plans, choices }).catch(() => undefined);
  },

  log: async (doses) => {
    const queue = new Map(get().queue.map((dose) => [keyOf(dose), dose]));
    for (const dose of doses) {
      if (isStronger(dose.status, queue.get(keyOf(dose))?.status)) queue.set(keyOf(dose), dose);
    }
    await get().save({ queue: [...queue.values()] });
  },

  choose: async (medicationIds, isOn) => {
    const choices = { ...get().choices };
    for (const id of medicationIds) choices[id] = isOn;
    await get().save({ choices });
  },
}));

const keyOf = (dose: QueuedDose) => doseKey(dose.medicationId, dose.scheduledAt);

/** The patient's own medicines, and those of family members only when that was asked for. */
export function isReminderOn(
  choices: Record<string, boolean>,
  medicationId: string,
  profileId: string | null,
): boolean {
  return choices[medicationId] ?? profileId === useSessionStore.getState().session?.profileId;
}

useSessionStore.subscribe((state, previous) => {
  if (state.status !== 'signedOut' || previous.status === 'signedOut') return;
  useReminderStore.setState({ ...EMPTY, isLoaded: false });
  void writeSecure(KEY, null).catch(() => undefined);
});
