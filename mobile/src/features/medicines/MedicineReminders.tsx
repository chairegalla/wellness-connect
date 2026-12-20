import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFeature } from '@/features/app-config/appConfigStore';
import { switchProfile } from '@/features/family/familyApi';
import { useLockStore } from '@/features/lock/lockStore';
import { useIsOnline } from '@/lib/network';
import { onReminderAnswered, setUpReminders } from './phoneReminders';
import { answerDose, refreshReminders, stopReminders } from './refreshReminders';

type Opening = { profileId: string; screen: '/medicines' | '/pharmacy' };

/** Shows nothing. Keeps the phone's reminders right and takes the answers to them. */
export function MedicineReminders() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const queryClient = useQueryClient();
  const isOn = useFeature('medications');
  const isOnline = useIsOnline();
  const isOpen = useLockStore(({ status, isCovered }) => status === 'unlocked' && !isCovered);
  const [opening, setOpening] = useState<Opening | null>(null);

  useEffect(() => {
    void setUpReminders(t).catch(() => undefined);
  }, [t]);

  useEffect(
    () =>
      onReminderAnswered(({ target, action }) => {
        if (target.kind === 'dose' && (action === 'taken' || action === 'skipped')) {
          void answerDose(queryClient, target, action);
        }
        const screen = action === 'order' ? '/pharmacy' : '/medicines';
        setOpening({ profileId: target.profileId, screen });
      }),
    [queryClient],
  );

  useEffect(() => {
    if (!isOn) void stopReminders();
    else if (isOpen && isOnline) void refreshReminders(queryClient);
    // In a new language, the reminders that are already set get new texts.
  }, [isOn, isOpen, isOnline, i18n.language, queryClient]);

  // Only once the patient has unlocked the app.
  useEffect(() => {
    if (!isOpen || !opening) return;
    setOpening(null);
    switchProfile(queryClient, opening.profileId)
      .then(() => router.navigate(opening.screen))
      .catch(() => undefined);
  }, [isOpen, opening, queryClient, router]);

  return null;
}
