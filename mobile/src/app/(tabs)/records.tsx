import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { ListRow } from '@/components/ui/ListRow';
import { Body, Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { useSeenReports } from '@/features/home/seenReports';
import { placeAndDay, reportTone, visitName } from '@/features/records/describe';
import { usePrescriptions, useReports, useVisits } from '@/features/records/recordsApi';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';
import { useSessionStore } from '@/store/session';

const KINDS = ['reports', 'prescriptions', 'visits'] as const;
type Kind = (typeof KINDS)[number];

export default function RecordsScreen() {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Kind>('reports');
  useSecureScreen();
  return (
    <Screen>
      <Segmented
        label={t('records.show')}
        options={KINDS.map((value) => ({ value, label: t(`records.${value}`) }))}
        value={kind}
        onChange={setKind}
      />
      {kind === 'reports' ? <Reports /> : null}
      {kind === 'prescriptions' ? <Prescriptions /> : null}
      {kind === 'visits' ? <Visits /> : null}
    </Screen>
  );
}

type ListProps<Item> = {
  query: Parameters<typeof QueryStatus>[0]['query'] & {
    data: Item[] | undefined;
    refetch: Parameters<typeof useRefetchOnFocus>[0];
  };
  none: string;
  children: (item: Item) => ReactNode;
};

function List<Item>({ query, none, children }: ListProps<Item>) {
  useRefetchOnFocus(query.refetch);
  if (!query.data) return <QueryStatus query={query} />;
  if (query.data.length === 0) return <Body muted>{none}</Body>;
  return <View>{query.data.map(children)}</View>;
}

function Reports() {
  const { t } = useTranslation();
  const router = useRouter();
  const reports = useReports();
  const profileId = useSessionStore((state) => state.activeProfileId);
  const markSeen = useSeenReports((state) => state.markSeen);
  // The home screen stops calling them new.
  useFocusEffect(
    useCallback(() => {
      if (profileId && reports.data) void markSeen(profileId);
    }, [profileId, reports.data, markSeen]),
  );
  return (
    <List query={reports} none={t('records.noReports')}>
      {(report) => (
        <ListRow
          key={report.reportId}
          title={report.title}
          details={[placeAndDay(report, report.collectedAt)]}
          state={t(`records.statuses.${report.status}`)}
          tone={reportTone(report.status)}
          onPress={() => router.push({ pathname: '/report', params: { id: report.reportId } })}
        />
      )}
    </List>
  );
}

function Prescriptions() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <List query={usePrescriptions()} none={t('records.noPrescriptions')}>
      {(item) => (
        <ListRow
          key={item.prescriptionId}
          title={item.doctor?.name ?? t('records.prescription')}
          details={[placeAndDay(item, item.issuedAt), item.medicineNames.join(', ')]}
          onPress={() =>
            router.push({ pathname: '/prescription', params: { id: item.prescriptionId } })
          }
        />
      )}
    </List>
  );
}

function Visits() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <List query={useVisits()} none={t('records.noVisits')}>
      {(visit) => (
        <ListRow
          key={visit.visitId}
          title={visitName(t, visit)}
          details={[placeAndDay(visit, visit.startedAt), visit.doctor?.name]}
          state={visit.hasDischargeSummary ? t('records.discharge') : null}
          onPress={() => router.push({ pathname: '/visit', params: { id: visit.visitId } })}
        />
      )}
    </List>
  );
}
