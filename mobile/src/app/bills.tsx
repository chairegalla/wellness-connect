import type { Bill, Deposit } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Heading } from '@/components/ui/DetailRow';
import { ListRow } from '@/components/ui/ListRow';
import { Body, Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { PaymentRow } from '@/features/payments/PaymentRow';
import { useBills, useDeposits, usePayments } from '@/features/payments/paymentsApi';
import { placeAndDay } from '@/features/records/describe';
import { formatRupees } from '@/lib/money';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

const KINDS = ['due', 'paid', 'payments'] as const;
type Kind = (typeof KINDS)[number];

export default function BillsScreen() {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Kind>('due');
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>
        <Segmented
          label={t('records.show')}
          options={KINDS.map((value) => ({ value, label: t(`bills.${value}`) }))}
          value={kind}
          onChange={setKind}
        />
        {kind === 'due' ? <Due /> : null}
        {kind === 'paid' ? <Paid /> : null}
        {kind === 'payments' ? <Payments /> : null}
      </Screen>
    </>
  );
}

function Due() {
  const { t } = useTranslation();
  const bills = useBills();
  const deposits = useDeposits();
  useRefetchOnFocus(bills.refetch);
  useRefetchOnFocus(deposits.refetch);
  const open = deposits.data?.deposits.filter(({ status }) => status === 'open') ?? [];
  const outstanding = bills.data?.outstanding ?? [];
  const isEmpty = bills.data && deposits.data && !open.length && !outstanding.length;
  return (
    <>
      {open.length ? (
        <View>
          <Heading>{t('deposits.title')}</Heading>
          {open.map((deposit) => (
            <DepositRow key={deposit.depositId} deposit={deposit} />
          ))}
        </View>
      ) : null}
      {outstanding.length ? (
        <View>
          {outstanding.map((bill) => (
            <BillRow key={bill.billId} bill={bill} />
          ))}
        </View>
      ) : null}
      {isEmpty ? <Body muted>{t('bills.noneDue')}</Body> : null}
      {!bills.data ? (
        <QueryStatus query={bills} />
      ) : !deposits.data ? (
        <QueryStatus query={deposits} />
      ) : null}
    </>
  );
}

function Paid() {
  const { t } = useTranslation();
  const bills = useBills();
  useRefetchOnFocus(bills.refetch);
  if (!bills.data) return <QueryStatus query={bills} />;
  if (!bills.data.paid.length) return <Body muted>{t('bills.nonePaid')}</Body>;
  return (
    <View>
      {bills.data.paid.map((bill) => (
        <BillRow key={bill.billId} bill={bill} />
      ))}
    </View>
  );
}

function Payments() {
  const { t } = useTranslation();
  const payments = usePayments();
  useRefetchOnFocus(payments.refetch);
  if (!payments.data) return <QueryStatus query={payments} />;
  if (!payments.data.payments.length) return <Body muted>{t('bills.noPayments')}</Body>;
  return (
    <View>
      {payments.data.payments.map((payment) => (
        <PaymentRow key={payment.paymentId} payment={payment} />
      ))}
    </View>
  );
}

function BillRow({ bill }: { bill: Bill }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { billId, kind, issuedAt, duePaise, totalPaise, status } = bill;
  const isPaid = status === 'paid';
  return (
    <ListRow
      title={formatRupees(isPaid ? totalPaise : duePaise)}
      details={[
        t(`bills.kinds.${kind}`),
        placeAndDay(bill, issuedAt),
        t('bills.number', { id: billId }),
      ]}
      state={t(`bills.statuses.${status}`)}
      tone={isPaid ? 'ok' : 'danger'}
      onPress={() => router.push({ pathname: '/bill', params: { id: billId } })}
    />
  );
}

function DepositRow({ deposit }: { deposit: Deposit }) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <ListRow
      title={formatRupees(deposit.duePaise)}
      details={[placeAndDay(deposit, deposit.requestedAt)]}
      state={t('deposits.requested')}
      tone="danger"
      onPress={() => router.push({ pathname: '/deposit', params: { id: deposit.depositId } })}
    />
  );
}
