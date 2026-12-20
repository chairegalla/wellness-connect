import type { Report, ReportResult } from '@wellness/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { DocumentButtons } from '@/components/DocumentButtons';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { ConfirmIdentity } from '@/features/lock/ConfirmIdentity';
import { placeAndDay } from '@/features/records/describe';
import { reportFile, useReport } from '@/features/records/recordsApi';
import { formatDateTime } from '@/lib/dates';
import { colors } from '@/lib/theme';
import { useSecureScreen } from '@/lib/useSecureScreen';
import { useSessionStore } from '@/store/session';

export default function ReportScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const report = useReport(id);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const confirm = useCallback(() => setIsConfirmed(true), []);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>
        {!report.data ? (
          <QueryStatus query={report} />
        ) : report.data.needsUnlock && !isConfirmed ? (
          <>
            <Title>{t('records.confirmTitle')}</Title>
            <Body muted>{t('records.confirmBody')}</Body>
            <ConfirmIdentity prompt={t('records.confirmTitle')} onConfirmed={confirm} />
          </>
        ) : (
          <Details report={report.data} />
        )}
      </Screen>
    </>
  );
}

function Details({ report }: { report: Report }) {
  const { t } = useTranslation();
  const router = useRouter();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  const { reportId, title, status, collectedAt, expectedAt, results, doctor } = report;
  const isHeld = status === 'awaiting-review' || status === 'collect-from-doctor';
  return (
    <>
      <View>
        <Title>{title}</Title>
        <Body muted>{placeAndDay(report, collectedAt)}</Body>
        {doctor ? <Body muted>{t('records.orderedBy', { name: doctor.name })}</Body> : null}
      </View>
      {status === 'final' ? null : <Notice tone="info" text={t(`records.explain.${status}`)} />}
      {expectedAt ? (
        <Body>{t('records.expected', { time: formatDateTime(expectedAt) })}</Body>
      ) : null}
      {results.length ? (
        <View>
          <Heading>{t('records.results')}</Heading>
          {results.map((result, index) => (
            <Result key={index} result={result} />
          ))}
        </View>
      ) : null}
      {report.canDownload ? (
        <DocumentButtons
          document={{ path: reportFile(reportId), profileId, fileName: 'report.pdf' }}
        />
      ) : null}
      {doctor && (isHeld || status === 'final') ? (
        <Button
          variant="secondary"
          label={t(isHeld ? 'records.bookDoctor' : 'records.bookFollowUp')}
          onPress={() => router.push({ pathname: '/book', params: { doctorId: doctor.doctorId } })}
        />
      ) : null}
    </>
  );
}

function Result({ result }: { result: ReportResult }) {
  const { t } = useTranslation();
  const { name, value, unit, referenceRange, flag } = result;
  const isOutside = flag !== null && flag !== 'normal';
  return (
    <View style={styles.result} accessible>
      <Text style={styles.name}>{name}</Text>
      <Text style={[styles.value, isOutside && styles.outside]}>
        {[value, unit].filter(Boolean).join(' ')}
        {isOutside ? ` · ${t(`records.flags.${flag}`)}` : null}
      </Text>
      {referenceRange ? (
        <Text style={styles.range}>{t('records.range', { range: referenceRange })}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  result: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  name: { fontSize: 15, lineHeight: 21, color: colors.text },
  value: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text },
  outside: { color: colors.danger },
  range: { fontSize: 14, lineHeight: 20, color: colors.muted },
});
