import type { BillDetails } from '@wellness/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { DetailRow } from '@/components/ui/DetailRow';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { PayForm } from '@/features/payments/PayForm';
import { PaymentHistory } from '@/features/payments/PaymentHistory';
import { useBill } from '@/features/payments/paymentsApi';
import { placeAndDay } from '@/features/records/describe';
import { formatRupees } from '@/lib/money';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

export default function BillScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const bill = useBill(id);
  useRefetchOnFocus(bill.refetch);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>{bill.data ? <Details bill={bill.data} /> : <QueryStatus query={bill} />}</Screen>
    </>
  );
}

function Details({ bill }: { bill: BillDetails }) {
  const { t } = useTranslation();
  const { billId, kind, issuedAt, lines, duePaise } = bill;
  const depositPaise = bill.deposits.reduce((sum, { amountPaise }) => sum + amountPaise, 0);
  // Only what there is: most bills have no insurance and no deposit.
  const deductions = [
    { label: t('bills.insurance'), paise: bill.insuranceCoveredPaise },
    { label: t('bills.deposits'), paise: depositPaise },
    { label: t('bills.paidSoFar'), paise: bill.paidPaise },
  ].filter(({ paise }) => paise > 0);
  return (
    <>
      <View>
        <Title>{t(`bills.kinds.${kind}`)}</Title>
        <Body muted>{placeAndDay(bill, issuedAt)}</Body>
        <Body muted>{t('bills.number', { id: billId })}</Body>
      </View>
      <View>
        {lines.map(({ description, amountPaise, gstPercent, gstPaise }, index) => (
          <DetailRow
            key={index}
            label={
              gstPercent > 0
                ? t('bills.withGst', {
                    name: description,
                    percent: gstPercent,
                    gst: formatRupees(gstPaise),
                  })
                : description
            }
            value={formatRupees(amountPaise + gstPaise)}
          />
        ))}
        <DetailRow label={t('bills.total')} value={formatRupees(bill.totalPaise)} />
        {deductions.map(({ label, paise }) => (
          <DetailRow key={label} label={label} value={`− ${formatRupees(paise)}`} />
        ))}
        <DetailRow label={t('bills.amountDue')} value={formatRupees(duePaise)} />
      </View>
      <PayForm
        purpose="BILL"
        targetId={billId}
        duePaise={duePaise}
        minimumPaise={bill.minimumPaise}
        paymentInProgressId={bill.paymentInProgressId}
      />
      <PaymentHistory payments={bill.payments} />
    </>
  );
}
