import type { PharmacyOrder, PharmacyOrderItem } from '@wellness/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CallBranchButton } from '@/components/CallBranchButton';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { DetailRow, Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { PayForm } from '@/features/payments/PayForm';
import { OrderProgress } from '@/features/pharmacy/OrderProgress';
import { useChangeOrder, useOrder } from '@/features/pharmacy/pharmacyApi';
import { SubstituteOffer } from '@/features/pharmacy/SubstituteOffer';
import { formatDateTime } from '@/lib/dates';
import { formatRupees } from '@/lib/money';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

export default function OrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const order = useOrder(id);
  useRefetchOnFocus(order.refetch);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>{order.data ? <Details order={order.data} /> : <QueryStatus query={order} />}</Screen>
    </>
  );
}

function Details({ order }: { order: PharmacyOrder }) {
  const { t } = useTranslation();
  const { orderId, status, items, branch, delivery, answerBy, message, pickupCode } = order;
  const isOver = status === 'cancelled' || status === 'delivered';
  return (
    <>
      <View>
        <Title>{t(`order.statuses.${status}`)}</Title>
        <Body muted>{t('order.placed', { time: formatDateTime(order.createdAt) })}</Body>
      </View>
      <Notice tone={status === 'on-hold' ? 'danger' : 'info'} text={explain(t, order)} />
      {message ? <Notice tone="info" text={t('order.message', { message })} /> : null}
      {pickupCode ? (
        <View>
          <DetailRow label={t('order.pickupCode')} value={pickupCode.split('').join(' ')} />
          <Body muted>{t('order.showCode')}</Body>
        </View>
      ) : null}
      {order.needsOriginalPrescription && !isOver ? (
        <Notice tone="info" text={t('order.bringOriginal')} />
      ) : null}
      {items.map((item) =>
        item.substitute?.status === 'proposed' ? (
          <SubstituteOffer key={item.medicineId} orderId={orderId} item={item} />
        ) : null,
      )}
      {order.duePaise > 0 && status !== 'awaiting-payment' ? (
        <Body>{t('order.payDifference')}</Body>
      ) : null}
      {order.duePaise > 0 && answerBy ? (
        <Body muted>{t('order.payBefore', { time: formatDateTime(answerBy) })}</Body>
      ) : null}
      <PayForm
        purpose="PHARMACY_ORDER"
        targetId={orderId}
        duePaise={order.duePaise}
        minimumPaise={order.duePaise}
        paymentInProgressId={order.paymentInProgressId}
      />
      <OrderProgress order={order} />
      <View>
        <Heading>{t('cart.medicines')}</Heading>
        {items.map((item) => (
          <DetailRow key={item.medicineId} label={describeItem(t, item)} value={item.name} />
        ))}
      </View>
      <View>
        {delivery ? (
          <DetailRow
            label={t('order.deliverTo')}
            value={`${delivery.address} · ${delivery.pincode}`}
          />
        ) : branch ? (
          <DetailRow label={t('order.pickUpAt')} value={`${branch.name}, ${branch.address}`} />
        ) : null}
        {delivery ? (
          <DetailRow label={t('cart.deliveryFee')} value={formatRupees(order.deliveryFeePaise)} />
        ) : null}
        <DetailRow label={t('bills.total')} value={formatRupees(order.totalPaise)} />
        <DetailRow label={t('order.paid')} value={formatRupees(order.paidPaise)} />
        {order.refundedPaise > 0 ? (
          <DetailRow label={t('order.refunded')} value={formatRupees(order.refundedPaise)} />
        ) : null}
      </View>
      <Actions order={order} />
      {order.pharmacyPhone ? <CallBranchButton phone={order.pharmacyPhone} /> : null}
    </>
  );
}

type Translate = ReturnType<typeof useTranslation>['t'];

function explain(
  t: Translate,
  { status, cancelReason, answerBy, canResume }: PharmacyOrder,
): string {
  if (status === 'cancelled') return t(`order.cancelled.${cancelReason ?? 'pharmacy'}`);
  if (status === 'on-hold') {
    return [
      t(canResume ? 'order.about.on-hold' : 'order.about.on-hold-all'),
      answerBy ? t('order.decideBefore', { time: formatDateTime(answerBy) }) : null,
    ]
      .filter(Boolean)
      .join(' ');
  }
  return t(`order.about.${status}`);
}

function describeItem(t: Translate, item: PharmacyOrderItem): string {
  const { quantity, packSize, amountPaise, status, substitute } = item;
  const packs = `${t('pharmacy.packs', { count: quantity })} · ${packSize}`;
  if (status !== 'active') return `${packs} · ${t(`order.items.${status}`)}`;
  return [
    packs,
    formatRupees(amountPaise),
    substitute?.status === 'accepted' ? t('order.items.replaced', { name: substitute.name }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Going on without the rejected items, and cancelling, which is asked for twice. */
function Actions({ order }: { order: PharmacyOrder }) {
  const { t } = useTranslation();
  const { mutate, isPending, error, variables } = useChangeOrder(order.orderId);
  const [isAsking, setIsAsking] = useState(false);
  const isCancelling =
    isPending && variables !== undefined && 'action' in variables && variables.action === 'cancel';
  const isPacked = ['packed', 'ready-for-pickup', 'out-for-delivery'].includes(order.status);
  return (
    <>
      {error ? <Notice tone="danger" text={errorText(t, error)} /> : null}
      {order.canResume ? (
        <Button
          label={t('order.resume')}
          onPress={() => mutate({ action: 'resume' })}
          busy={isPending && !isCancelling}
          disabled={isCancelling}
        />
      ) : null}
      {isPacked ? <Body muted>{t('order.tooLate')}</Body> : null}
      {order.canCancel && !isAsking ? (
        <Button variant="danger" label={t('order.cancel')} onPress={() => setIsAsking(true)} />
      ) : null}
      {order.canCancel && isAsking ? (
        <>
          <Body>{t(order.paidPaise > 0 ? 'order.sureRefund' : 'order.sure')}</Body>
          <Button
            variant="danger"
            label={t('order.cancelNow')}
            onPress={() => mutate({ action: 'cancel' }, { onSettled: () => setIsAsking(false) })}
            busy={isCancelling}
          />
          <Button variant="link" label={t('order.keep')} onPress={() => setIsAsking(false)} />
        </>
      ) : null}
    </>
  );
}
