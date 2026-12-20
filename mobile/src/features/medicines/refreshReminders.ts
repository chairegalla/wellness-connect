import type { Dose, Medication } from '@wellness/contracts';
import { doseSyncSchema } from '@wellness/contracts';
import type { QueryClient } from '@tanstack/react-query';
import i18n from 'i18next';
import { familyQuery } from '@/features/family/familyApi';
import { useLockStore } from '@/features/lock/lockStore';
import { ownProfileQuery } from '@/features/profile/profileApi';
import { ApiError, apiRequest, errorCode } from '@/lib/api';
import { useSessionStore } from '@/store/session';
import { DOSES_PATH, dosesQuery, medicinesQuery } from './medicineQueries';
import { MAX_REMINDERS, removeAllReminders, removeReminder, setReminders } from './phoneReminders';
import { doseReminderId, missedDoses, nextPlan, remindersFor } from './planReminders';
import { isReminderOn, useReminderStore, type Plan, type QueuedDose } from './reminderStore';
import { mergeStatuses, statusByDose, type DoseStatus } from './schedule';

/** The most that the API takes at once. */
const MAX_DOSES = 200;
const HOUR_MS = 60 * 60_000;

/** Sending these again would give the same answer, so the doses are given up. */
const isFinal = (error: unknown) =>
  error instanceof ApiError && [400, 403, 404].includes(error.status ?? 0);

/** Sends what the API does not have yet. What cannot be sent now stays on the phone. */
async function sendDoses(queryClient: QueryClient): Promise<void> {
  const { queue } = useReminderStore.getState();
  for (const profileId of new Set(queue.map((dose) => dose.profileId))) {
    const ofProfile = queue.filter((dose) => dose.profileId === profileId);
    for (let start = 0; start < ofProfile.length; start += MAX_DOSES) {
      const batch = ofProfile.slice(start, start + MAX_DOSES);
      try {
        const { doses } = await apiRequest(DOSES_PATH, doseSyncSchema, {
          method: 'POST',
          body: { doses: batch.map(({ profileId: _, ...dose }) => dose) },
          profileId,
        });
        // Before they leave the queue, or the screens would show them as open for a moment.
        queryClient.setQueryData<Dose[]>(
          dosesQuery(profileId).queryKey,
          (current) => current && [...current, ...doses],
        );
      } catch (error) {
        if (!isFinal(error)) throw error;
      }
      const isSent = new Set<QueuedDose>(batch);
      const { queue: current, save } = useReminderStore.getState();
      await save({ queue: current.filter((dose) => !isSent.has(dose)) });
    }
  }
}

type Person = { profileId: string; medicines: Medication[]; statuses: Map<string, DoseStatus> };

/** Null for someone this account may no longer see. */
async function loadPerson(queryClient: QueryClient, profileId: string): Promise<Person | null> {
  try {
    const [medicines, doses] = await Promise.all([
      queryClient.fetchQuery({ ...medicinesQuery(profileId), staleTime: 0 }),
      queryClient.fetchQuery({ ...dosesQuery(profileId), staleTime: 0 }),
    ]);
    return { profileId, medicines, statuses: statusByDose(doses) };
  } catch (error) {
    if (errorCode(error) === 'PROFILE_NOT_LINKED') return null;
    throw error;
  }
}

async function loadNames(
  queryClient: QueryClient,
  profileIds: string[],
): Promise<Map<string, string>> {
  const ownId = useSessionStore.getState().session!.profileId;
  const names = new Map<string, string>();
  if (profileIds.includes(ownId)) {
    const own = await queryClient.fetchQuery({ ...ownProfileQuery(ownId), staleTime: HOUR_MS });
    names.set(ownId, own.fullName);
  }
  if (profileIds.some((id) => id !== ownId)) {
    const { members } = await queryClient.fetchQuery({ ...familyQuery, staleTime: HOUR_MS });
    for (const { id, fullName } of members) names.set(id, fullName);
  }
  return names;
}

/** Throws when there is no network. The reminders that were set then stay as they are. */
async function refresh(queryClient: QueryClient): Promise<void> {
  const { session, activeProfileId } = useSessionStore.getState();
  const store = useReminderStore.getState;
  if (!session) return;
  await store().load();
  await sendDoses(queryClient);

  const profileIds = new Set([session.profileId, activeProfileId ?? session.profileId]);
  for (const { profileId } of Object.values(store().plans)) profileIds.add(profileId);
  const loaded = await Promise.all([...profileIds].map((id) => loadPerson(queryClient, id)));
  const people = loaded.filter((person) => person !== null);

  const now = Date.now();
  const { plans: before, choices } = store();
  const statuses = new Map(people.map((person) => [person.profileId, person.statuses]));
  const missed = Object.entries(before).flatMap(([id, plan]) =>
    statuses.has(plan.profileId)
      ? missedDoses(id, plan, withQueue(statuses.get(plan.profileId)!), now)
      : [],
  );
  await store().log(missed);

  const plans: Record<string, Plan> = {};
  const planned = [];
  for (const { profileId, medicines, statuses: sent } of people) {
    const known = withQueue(sent);
    for (const medicine of medicines) {
      const { id, status, doseTimes } = medicine;
      const isPlanned = status !== 'ended' && doseTimes.length > 0;
      if (!isPlanned || !isReminderOn(choices, id, profileId)) continue;
      const previous = before[id];
      const plan = nextPlan(profileId, medicine, previous, known, now);
      const wasWarned = previous?.refillAt === plan.refillAt && (plan.refillAt ?? now) < now;
      plans[id] = plan;
      planned.push({ profileId, medicine, plan, statuses: known, wasWarned });
    }
  }
  const names = await loadNames(queryClient, [
    ...new Set(planned.map(({ profileId }) => profileId)),
  ]);
  const withNames = planned.map((entry) => ({ ...entry, name: names.get(entry.profileId) ?? '' }));
  // Signed out in the meantime: nothing may be left on the phone.
  if (useSessionStore.getState().session?.accountId !== session.accountId) return;
  await setReminders(remindersFor(i18n.t, withNames, now, MAX_REMINDERS));
  await store().save({ plans });
  if (missed.length) await sendDoses(queryClient);
}

/** What was answered on this phone counts too, whether it has been sent or not. */
function withQueue(statuses: Map<string, DoseStatus>): Map<string, DoseStatus> {
  return mergeStatuses(statuses, statusByDose(useReminderStore.getState().queue));
}

let running: Promise<void> | null = null;
let isAskedAgain = false;

/**
 * Sends the answers that are waiting, logs what was missed, and sets the phone's reminders from
 * the latest lists. Asked for while it runs, it runs once more.
 */
export function refreshReminders(queryClient: QueryClient): Promise<void> {
  if (running) {
    isAskedAgain = true;
    return running;
  }
  running = (async () => {
    do {
      isAskedAgain = false;
      await refresh(queryClient).catch(() => undefined);
    } while (isAskedAgain);
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Takes every reminder off the phone, also those that are being set at this moment. */
export async function stopReminders(): Promise<void> {
  await running;
  await removeAllReminders();
}

/** Saves an answer on the phone at once, and sends it as soon as there is a network. */
export async function answerDose(
  queryClient: QueryClient,
  dose: Pick<QueuedDose, 'profileId' | 'medicationId' | 'scheduledAt'>,
  status: 'taken' | 'skipped',
): Promise<void> {
  const { load, log } = useReminderStore.getState();
  await load();
  await log([{ ...dose, status, recordedAt: new Date().toISOString() }]);
  await removeReminder(doseReminderId(dose.medicationId, Date.parse(dose.scheduledAt)));
  // The answer to a reminder is saved although the app is locked. The rest waits for the PIN.
  if (useLockStore.getState().status === 'unlocked') void refreshReminders(queryClient);
}
