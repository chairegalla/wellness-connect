import type { Payment } from '@wellness/contracts';
import { useCanGoBack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CallBranchButton } from '@/components/CallBranchButton';
import { DocumentButtons } from '@/components/DocumentButtons';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { DetailRow } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { Checkout } from '@/features/payments/Checkout';
import { describePayment } from '@/features/payments/PaymentRow';
import {
  isOpen,
  receiptFile,
  useCancelPayment,
  usePayment,
  useRefreshAfterPayment,
} from '@/features/payments/paymentsApi';
import { formatDateTime, formatTime } from '@/lib/dates';
import { formatRupees } from '@/lib/money';
import { useSecureScreen } from '@/lib/useSecureScreen';
import { useSessionStore } from '@/store/session';

type Translate = ReturnType<typeof useTranslation>['t'];

/** The checkout, then what became of the payment. Only the backend knows whether it arrived. */
export default function PaymentScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [isClosed, setIsClosed] = useState(false);
  const payment = usePayment(id, isClosed);
  const cancel = useCancelPayment(id);
  const refresh = useRefreshAfterPayment();
  const { data } = payment;
  useSecureScreen();

  // Nobody may begin to pay after this: the money would only be sent back.
  const checkout = data?.status === 'processing' && !isClosed ? data.checkout : null;
  const expiresAt = checkout?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(() => setIsClosed(true), Date.parse(expiresAt) - Date.now());
    return () => clearTimeout(timer);
  }, [expiresAt]);

  const isSettled = data !== undefined && !isOpen(data);
  useEffect(() => {
    if (isSettled) void refresh();
    // Only once, at the moment it is settled: `refresh` is new each time.
  }, [isSettled]);

  const close = () => {
    setIsClosed(true);
    void payment.refetch();
  };
  return (
    <>
      <ProfileBanner />
      <Screen>
        {!data ? (
          <QueryStatus query={payment} />
        ) : checkout ? (
          <>
            <Summary payment={data} />
            <Body muted>{t('payments.payBy', { time: formatTime(checkout.expiresAt) })}</Body>
            <Checkout checkout={checkout} onClose={close} />
            {cancel.error ? <Notice tone="danger" text={errorText(t, cancel.error)} /> : null}
            <Button
              variant="link"
              label={t('payments.doNotPay')}
              onPress={() => cancel.mutate(undefined, { onSuccess: () => setIsClosed(true) })}
              busy={cancel.isPending}
            />
          </>
        ) : (
          <Result payment={data} />
        )}
      </Screen>
    </>
  );
}

function Summary({ payment }: { payment: Payment }) {
  const { t } = useTranslation();
  const { purpose, amountPaise, branch } = payment;
  return (
    <View>
      <Title>{formatRupees(amountPaise)}</Title>
      <Body muted>{t(`payments.purposes.${purpose}`)}</Body>
      {branch ? <Body muted>{branch.name}</Body> : null}
    </View>
  );
}

function Result({ payment }: { payment: Payment }) {
  const { t } = useTranslation();
  const router = useRouter();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  const { paymentId, status, outcome, refund, appointmentId, paidAt, branch, document } = payment;
  const { purpose, targetId } = payment;
  const canGoBack = useCanGoBack();
  const isBad = status === 'failed' || refund?.status === 'failed';
  return (
    <>
      <Summary payment={payment} />
      <Notice tone={isBad ? 'danger' : 'info'} text={explain(t, payment)} />
      <View>
        <DetailRow label={t('appointments.status')} value={describePayment(t, payment)} />
        {paidAt ? <DetailRow label={t('payments.paidOn')} value={formatDateTime(paidAt)} /> : null}
        {refund ? (
          <DetailRow label={t('appointments.refund')} value={formatRupees(refund.amountPaise)} />
        ) : null}
        <DetailRow label={t('payments.number')} value={paymentId} />
      </View>
      {outcome === 'booked' && appointmentId ? (
        <Button
          label={t('payments.viewAppointment')}
          onPress={() => {
            // Going back from there leads to the tabs, not to the payment.
            if (router.canDismiss()) router.dismissAll();
            router.push({ pathname: '/appointment', params: { id: appointmentId } });
          }}
        />
      ) : null}
      {purpose === 'PHARMACY_ORDER' ? (
        <Button
          variant={status === 'failed' ? 'secondary' : 'primary'}
          label={t('payments.viewOrder')}
          onPress={() => {
            if (router.canDismiss()) router.dismissAll();
            router.push({ pathname: '/order', params: { id: targetId } });
          }}
        />
      ) : null}
      {document ? (
        <DocumentButtons
          openLabel={t(`payments.documents.${document}`)}
          document={{ path: receiptFile(paymentId), profileId, fileName: `${document}.pdf` }}
        />
      ) : null}
      {status === 'failed' && canGoBack ? (
        <Button label={t('common.tryAgain')} onPress={() => router.back()} />
      ) : null}
      {refund?.status === 'failed' && branch ? <CallBranchButton phone={branch.phone} /> : null}
    </>
  );
}

function explain(t: Translate, { status, failure, outcome, refund, amountPaise }: Payment): string {
  if (refund?.status === 'failed') return t('payments.explain.refundFailed');
  if (outcome === 'refunded') return t('payments.explain.refunded');
  if (refund) {
    const isPart = refund.amountPaise < amountPaise;
    return t(isPart ? 'payments.explain.partRefunded' : 'payments.explain.cancelled');
  }
  if (status === 'failed') return t(`payments.failures.${failure ?? 'declined'}`);
  if (status === 'processing') return t('payments.explain.processing');
  return t(`payments.explain.${outcome ?? 'pending'}`);
}
