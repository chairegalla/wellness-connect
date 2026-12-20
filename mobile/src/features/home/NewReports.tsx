import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Heading } from '@/components/ui/DetailRow';
import { ListRow } from '@/components/ui/ListRow';
import { placeAndDay } from '@/features/records/describe';
import { useReports } from '@/features/records/recordsApi';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSessionStore } from '@/store/session';
import { newReports, useSeenReports } from './seenReports';

/** One report opens itself, and several open the list. The records screen says so on errors. */
export function NewReports() {
  const { t } = useTranslation();
  const router = useRouter();
  const profileId = useSessionStore((state) => state.activeProfileId);
  const { seenAt, load, markSeen } = useSeenReports();
  const reports = useReports();
  const [openedAt] = useState(() => Date.now());
  useRefetchOnFocus(reports.refetch);
  useEffect(() => void load(), [load]);
  if (!reports.data || !seenAt || !profileId) return null;
  const ready = newReports(reports.data, seenAt[profileId], openedAt);
  const [first] = ready;
  if (!first) return null;
  return (
    <View>
      <Heading>{t('home.newReports')}</Heading>
      {ready.length === 1 ? (
        <ListRow
          title={first.title}
          details={[placeAndDay(first, first.collectedAt)]}
          onPress={() => {
            void markSeen(profileId);
            router.push({ pathname: '/report', params: { id: first.reportId } });
          }}
        />
      ) : (
        <ListRow
          title={t('home.reportCount', { count: ready.length })}
          details={[ready.map(({ title }) => title).join(', ')]}
          onPress={() => router.navigate('/records')}
        />
      )}
    </View>
  );
}
