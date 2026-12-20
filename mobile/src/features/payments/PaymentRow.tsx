import type { Payment } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { ListRow } from '@/components/ui/ListRow';
import { formatDateTime, formatDayOf } from '@/lib/dates';
import { formatRupees } from '@/lib/money';

/** For example "Paid" or "Refunded on 12 Dec 2026". */
export function describePayment(t: TFunction, { status, refund }: Payment): string {
  if (refund) {
    return refund.status === 'processed' && refund.processedAt
      ? t('payments.refundedOn', { date: formatDayOf(refund.processedAt) })
      : t(`payments.refunds.${refund.status}`);
  }
  return t(`payments.statuses.${status}`);
}

export function PaymentRow({ payment }: { payment: Payment }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { paymentId, purpose, amountPaise, startedAt, paidAt, status, refund } = payment;
  const isBad = status === 'failed' || refund?.status === 'failed';
  return (
    <ListRow
      title={formatRupees(amountPaise)}
      details={[t(`payments.purposes.${purpose}`), formatDateTime(paidAt ?? startedAt)]}
      state={describePayment(t, payment)}
      tone={isBad ? 'danger' : status === 'paid' && !refund ? 'ok' : 'muted'}
      onPress={() => router.push({ pathname: '/payment', params: { id: paymentId } })}
    />
  );
}
