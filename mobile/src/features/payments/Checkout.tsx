import type { Payment } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { errorText } from '@/features/auth/errorText';
import { apiCommand } from '@/lib/api';

const MOCK_KEY = 'mock-checkout-key';

type MockResult = 'captured' | 'failed' | 'created';
type Props = {
  checkout: NonNullable<Payment['checkout']>;
  /** The checkout has closed. Whether the money was taken, only the backend can say. */
  onClose: () => void;
};

/**
 * The gateway's own payment page, where the patient enters card or UPI details. This app never sees
 * them. The hospital's gateway account decides which page this will be. Until then only the test
 * gateway of the backend is here: it takes no money.
 */
export function Checkout({ checkout, onClose }: Props) {
  const { t } = useTranslation();
  const pay = useMutation({
    mutationFn: (result: MockResult) =>
      apiCommand(`/v1/mock-checkout/${encodeURIComponent(checkout.gatewayOrderId)}`, {
        method: 'POST',
        body: { result },
      }),
    onSuccess: onClose,
  });
  if (checkout.key !== MOCK_KEY) {
    return <Notice tone="danger" text={t('payments.noCheckout')} />;
  }
  const choice = (result: MockResult) => ({
    onPress: () => pay.mutate(result),
    busy: pay.isPending && pay.variables === result,
    disabled: pay.isPending && pay.variables !== result,
  });
  return (
    <>
      <Notice tone="info" text={t('payments.testCheckout')} />
      {pay.error ? <Notice tone="danger" text={errorText(t, pay.error)} /> : null}
      <Button label={t('payments.testPaid')} {...choice('captured')} />
      <Button variant="secondary" label={t('payments.testFailed')} {...choice('failed')} />
      <Button variant="secondary" label={t('payments.testLate')} {...choice('created')} />
    </>
  );
}
