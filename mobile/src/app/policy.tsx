import type { Coverage, InsurancePolicy } from '@wellness/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { DetailRow, Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { shortBranchName } from '@/features/doctors/filters';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { policyDates } from '@/features/insurance/describe';
import { usePolicies } from '@/features/insurance/insuranceApi';
import { formatDayOf } from '@/lib/dates';
import { formatRupees } from '@/lib/money';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

export default function PolicyScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const policies = usePolicies();
  const policy = policies.data?.find((entry) => entry.id === id);
  useRefetchOnFocus(policies.refetch);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>
        {policy ? (
          <Details policy={policy} />
        ) : policies.data ? (
          <Body>{t('errors.POLICY_NOT_FOUND')}</Body>
        ) : (
          <QueryStatus query={policies} />
        )}
      </Screen>
    </>
  );
}

function Details({ policy }: { policy: InsurancePolicy }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { id, insurer, status, cashlessBranches, coverage } = policy;
  const needsUpdate = status === 'expired' || status === 'rejected';
  const places = cashlessBranches.map(({ name }) => shortBranchName(name)).join(', ');
  return (
    <>
      <View>
        <Title>{insurer?.name ?? t('insurance.unknownInsurer')}</Title>
        <Body muted>{t(`insurance.statuses.${status}`)}</Body>
      </View>
      <Notice
        tone={needsUpdate ? 'danger' : 'info'}
        text={[t(`policy.about.${status}`), policy.rejectionReason].filter(Boolean).join(' ')}
      />
      {policy.cashlessAvailable ? null : <Notice tone="info" text={t('policy.noCashless')} />}
      <View>
        <DetailRow
          label={t('policy.number')}
          value={t('insurance.numberEnds', { ending: policy.policyNumberEnding })}
        />
        <DetailRow label={t('policy.holder')} value={policy.holderName} />
        <DetailRow label={t('policy.valid')} value={policyDates(policy)} />
        {places ? <DetailRow label={t('policy.cashlessAt')} value={places} /> : null}
      </View>
      {status === 'verified' ? <Covered coverage={coverage} /> : null}
      <Button
        variant={needsUpdate ? 'primary' : 'secondary'}
        label={t('policy.update')}
        onPress={() => router.push({ pathname: '/edit-policy', params: { id } })}
      />
    </>
  );
}

function Covered({ coverage }: { coverage: Coverage | null }) {
  const { t } = useTranslation();
  if (!coverage) {
    return (
      <View>
        <Heading>{t('policy.coverage')}</Heading>
        <Body muted>{t('policy.noCoverage')}</Body>
      </View>
    );
  }
  const { sumInsuredPaise, availablePaise, coPayPercent, roomRentLimitPaise, updatedAt } = coverage;
  const unknown = t('policy.unknown');
  return (
    <View>
      <Heading>{t('policy.coverage')}</Heading>
      <DetailRow label={t('policy.sumInsured')} value={formatRupees(sumInsuredPaise)} />
      <DetailRow
        label={t('policy.available')}
        value={availablePaise === null ? unknown : formatRupees(availablePaise)}
      />
      <DetailRow
        label={t('policy.coPay')}
        value={coPayPercent === null ? unknown : t('policy.coPayOf', { percent: coPayPercent })}
      />
      <DetailRow
        label={t('policy.roomRent')}
        value={
          roomRentLimitPaise === null
            ? unknown
            : t('policy.perDay', { amount: formatRupees(roomRentLimitPaise) })
        }
      />
      <Body muted>{t('policy.updated', { day: formatDayOf(updatedAt) })}</Body>
    </View>
  );
}
