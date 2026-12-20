import type { Visit } from '@wellness/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { DocumentButtons } from '@/components/DocumentButtons';
import { QueryStatus } from '@/components/QueryStatus';
import { DetailRow, Heading } from '@/components/ui/DetailRow';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { visitName } from '@/features/records/describe';
import { claimFile, dischargeFile, useVisit } from '@/features/records/recordsApi';
import { formatDateTime, formatDayOf } from '@/lib/dates';
import { useSecureScreen } from '@/lib/useSecureScreen';
import { useSessionStore } from '@/store/session';

export default function VisitScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const visit = useVisit(id);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>{visit.data ? <Details visit={visit.data} /> : <QueryStatus query={visit} />}</Screen>
    </>
  );
}

function Details({ visit }: { visit: Visit }) {
  const { t } = useTranslation();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  const { visitId, type, startedAt, endedAt, doctor, branch, summary } = visit;
  return (
    <>
      <Title>{visitName(t, visit)}</Title>
      <View>
        {type === 'inpatient' ? (
          <>
            <DetailRow label={t('records.admitted')} value={formatDayOf(startedAt)} />
            <DetailRow
              label={t('records.discharged')}
              value={endedAt ? formatDayOf(endedAt) : t('records.notDischarged')}
            />
          </>
        ) : (
          <DetailRow label={t('records.date')} value={formatDateTime(startedAt)} />
        )}
        {doctor ? (
          <DetailRow label={t('records.doctor')} value={`${doctor.name} · ${doctor.specialty}`} />
        ) : null}
        {branch ? <DetailRow label={t('records.branch')} value={branch.name} /> : null}
      </View>
      {summary ? (
        <View>
          <Heading>{t('records.summary')}</Heading>
          <Body>{summary}</Body>
        </View>
      ) : null}
      {visit.hasDischargeSummary ? (
        <DocumentButtons
          openLabel={t('records.openDischarge')}
          document={{ path: dischargeFile(visitId), profileId, fileName: 'discharge-summary.pdf' }}
        />
      ) : null}
      {visit.hasClaimDocuments ? (
        <>
          <Heading>{t('records.claimTitle')}</Heading>
          <Body>{t('records.claimIntro')}</Body>
          <Body muted>{t('records.claimLeftOut')}</Body>
          <DocumentButtons
            openLabel={t('records.openClaim')}
            document={{ path: claimFile(visitId), profileId, fileName: 'claim-documents.pdf' }}
          />
        </>
      ) : null}
    </>
  );
}
