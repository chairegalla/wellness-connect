import type { Medication } from '@wellness/contracts';
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Linking } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { askExactTimes, askPermission, readPermission, type Permission } from './phoneReminders';
import { refreshReminders } from './refreshReminders';
import { isReminderOn, useReminderStore } from './reminderStore';

const LABELS = {
  askable: 'medicines.allow',
  late: 'medicines.allowExact',
  denied: 'medicines.openSettings',
} as const;

/** Says so when the phone does not let the app remind of these medicines, or not on time. */
export function ReminderPermission({ medicines }: { medicines: Medication[] }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const profileId = useSessionStore((state) => state.activeProfileId);
  const choices = useReminderStore((state) => state.choices);
  // Read again when the patient comes back from the phone's settings.
  const isCovered = useLockStore((state) => state.isCovered);
  const [permission, setPermission] = useState<Permission | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (isCovered) return;
      let isGone = false;
      readPermission().then(
        (next) => {
          if (!isGone) setPermission(next);
        },
        () => undefined,
      );
      return () => {
        isGone = true;
      };
    }, [isCovered]),
  );
  const isNeeded = medicines.some(
    ({ id, doseTimes }) => doseTimes.length > 0 && isReminderOn(choices, id, profileId),
  );
  if (!isNeeded || permission === null || permission === 'granted') return null;
  const allow = async () => {
    if (permission === 'askable') setPermission(await askPermission());
    else if (permission === 'late') {
      setPermission(await askExactTimes());
      await refreshReminders(queryClient);
    } else await Linking.openSettings();
  };
  const isLate = permission === 'late';
  return (
    <>
      <Notice
        tone={isLate ? 'info' : 'danger'}
        text={t(isLate ? 'medicines.late' : 'medicines.notAllowed')}
      />
      <Button
        variant="secondary"
        label={t(LABELS[permission])}
        onPress={() => void allow().catch(() => undefined)}
      />
    </>
  );
}
