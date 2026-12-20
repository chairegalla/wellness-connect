import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { TextField } from '@/components/ui/TextField';
import { errorText } from '@/features/auth/errorText';
import { formatRupees } from '@/lib/money';
import { toPaise } from './amount';
import { useStartPayment } from './paymentsApi';

type Props = {
  /** A pharmacy order is always paid in full. */
  purpose: 'BILL' | 'DEPOSIT' | 'PHARMACY_ORDER';
  targetId: string;
  duePaise: number;
  minimumPaise: number;
  paymentInProgressId: string | null;
};

/** Pays all that is due, or a part of it that the patient enters. */
export function PayForm({ purpose, targetId, duePaise, minimumPaise, paymentInProgressId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const start = useStartPayment();
  const [isPart, setIsPart] = useState(false);
  const [text, setText] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);

  if (duePaise <= 0) return null;
  if (paymentInProgressId) {
    return (
      <>
        <Notice tone="info" text={t('payments.inProgress')} />
        <Button
          label={t('payments.viewInProgress')}
          onPress={() => router.push({ pathname: '/payment', params: { id: paymentInProgressId } })}
        />
      </>
    );
  }
  const limits = { minimum: formatRupees(minimumPaise), due: formatRupees(duePaise) };
  const pay = (amountPaise: number) =>
    start.mutate(
      purpose === 'PHARMACY_ORDER' ? { purpose, targetId } : { purpose, targetId, amountPaise },
      {
        // Coming back here, the amount must not be one tap away from being paid again.
        onSuccess: () => {
          setIsPart(false);
          setText('');
        },
      },
    );
  const payPart = () => {
    const paise = toPaise(text);
    const isValid = paise !== null && paise >= minimumPaise && paise <= duePaise;
    setIsInvalid(!isValid);
    if (isValid) pay(paise);
  };
  const error = start.error ? <Notice tone="danger" text={errorText(t, start.error)} /> : null;

  if (isPart) {
    return (
      <>
        <TextField
          label={t('payments.amount')}
          prefix="₹"
          keyboardType="decimal-pad"
          value={text}
          onChangeText={(value) => {
            setText(value);
            setIsInvalid(false);
          }}
          error={isInvalid ? t('payments.amountLimits', limits) : undefined}
        />
        {error}
        <Button label={t('payments.payAmount')} onPress={payPart} busy={start.isPending} />
        <Button
          variant="link"
          label={t('common.cancel')}
          onPress={() => setIsPart(false)}
          disabled={start.isPending}
        />
      </>
    );
  }
  return (
    <>
      {error}
      <Button
        label={t('payments.pay', { amount: limits.due })}
        onPress={() => pay(duePaise)}
        busy={start.isPending}
      />
      {minimumPaise < duePaise ? (
        <Button
          variant="secondary"
          label={t('payments.payPart')}
          onPress={() => setIsPart(true)}
          disabled={start.isPending}
        />
      ) : null}
    </>
  );
}
