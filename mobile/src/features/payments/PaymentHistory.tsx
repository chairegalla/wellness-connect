import type { Payment } from '@wellness/contracts';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Heading } from '@/components/ui/DetailRow';
import { PaymentRow } from './PaymentRow';

/** Payments made in the app for one bill or deposit. Nothing when there are none. */
export function PaymentHistory({ payments }: { payments: Payment[] }) {
  const { t } = useTranslation();
  if (payments.length === 0) return null;
  return (
    <View>
      <Heading>{t('bills.paymentsInApp')}</Heading>
      {payments.map((payment) => (
        <PaymentRow key={payment.paymentId} payment={payment} />
      ))}
    </View>
  );
}
