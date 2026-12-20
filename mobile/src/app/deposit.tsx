import type { Deposit } from '@wellness/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { DetailRow } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { PayForm } from '@/features/payments/PayForm';
import { PaymentHistory } from '@/features/payments/PaymentHistory';
import { useDeposits } from '@/features/payments/paymentsApi';
import { formatDayOf } from '@/lib/dates';
import { formatRupees } from '@/lib/money';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

export default function DepositScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const deposits = useDeposits();
  const deposit = deposits.data?.deposits.find(({ depositId }) => depositId === id);
  useRefetchOnFocus(deposits.refetch);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>
        {deposit ? (
          <Details deposit={deposit} />
        ) : deposits.data ? (
          <Body>{t('errors.DEPOSIT_NOT_FOUND')}</Body>
        ) : (
          <QueryStatus query={deposits} />
        )}
      </Screen>
    </>
  );
}

function Details({ deposit }: { deposit: Deposit }) {
  const { t } = useTranslation();
  const { depositId, admissionId, admittedAt, dueAt, branch, status } = deposit;
  return (
    <>
      <Title>{t('deposits.one')}</Title>
      <Body muted>{t('deposits.explain')}</Body>
      {status === 'open' ? null : <Notice tone="info" text={t(`deposits.statuses.${status}`)} />}
      <View>
        {branch ? <DetailRow label={t('records.branch')} value={branch.name} /> : null}
        <DetailRow label={t('records.admitted')} value={formatDayOf(admittedAt)} />
        <DetailRow label={t('deposits.admission')} value={admissionId} />
        <DetailRow label={t('deposits.amount')} value={formatRupees(deposit.requestedPaise)} />
        {deposit.paidPaise > 0 ? (
          <DetailRow label={t('bills.paidSoFar')} value={formatRupees(deposit.paidPaise)} />
        ) : null}
        {dueAt ? <DetailRow label={t('deposits.due')} value={formatDayOf(dueAt)} /> : null}
      </View>
      <PayForm
        purpose="DEPOSIT"
        targetId={depositId}
        duePaise={deposit.duePaise}
        minimumPaise={deposit.minimumPaise}
        paymentInProgressId={deposit.paymentInProgressId}
      />
      <PaymentHistory payments={deposit.payments} />
    </>
  );
}
