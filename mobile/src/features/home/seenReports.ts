import type { ReportSummary } from '@wellness/contracts';
import { z } from 'zod';
import { create } from 'zustand';
import { readSecure, writeSecure } from '@/lib/secureStorage';
import { useSessionStore } from '@/store/session';

const KEY = 'reports-seen';
/** On a new phone, older reports than this are not called new. */
const NEW_FOR_MS = 30 * 24 * 60 * 60_000;

/** When the reports of each person were last looked at on this phone, in milliseconds. */
const seenSchema = z.record(z.string(), z.number());

type SeenReports = {
  /** Null until it has been read. */
  seenAt: z.infer<typeof seenSchema> | null;
  load: () => Promise<void>;
  markSeen: (profileId: string) => Promise<void>;
};

export const useSeenReports = create<SeenReports>()((set, get) => ({
  seenAt: null,

  load: async () => {
    if (get().seenAt) return;
    const saved = await readSecure(KEY, seenSchema).catch(() => null);
    if (!get().seenAt) set({ seenAt: saved ?? {} });
  },

  markSeen: async (profileId) => {
    await get().load();
    const seenAt = { ...get().seenAt, [profileId]: Date.now() };
    set({ seenAt });
    await writeSecure(KEY, seenAt).catch(() => undefined);
  },
}));

/** Reports whose results became final since this person's reports were last looked at. */
export function newReports(
  reports: ReportSummary[],
  seenAt: number | undefined,
  now: number,
): ReportSummary[] {
  const since = seenAt ?? now - NEW_FOR_MS;
  return reports.filter(
    ({ status, reportedAt }) =>
      status === 'final' && reportedAt !== null && Date.parse(reportedAt) > since,
  );
}

useSessionStore.subscribe((state, previous) => {
  if (state.status !== 'signedOut' || previous.status === 'signedOut') return;
  useSeenReports.setState({ seenAt: null });
  void writeSecure(KEY, null).catch(() => undefined);
});
