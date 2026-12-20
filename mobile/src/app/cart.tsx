import type { CartProblem, CartQuote, NewPharmacyOrder, Pharmacy } from '@wellness/contracts';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { DetailRow, Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { TextField } from '@/components/ui/TextField';
import { errorText } from '@/features/auth/errorText';
import { shortBranchName } from '@/features/doctors/filters';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { setQuantity, type Cart, type CartItem } from '@/features/pharmacy/cartStore';
import { MedicineRow } from '@/features/pharmacy/MedicineRow';
import { useCart, usePharmacies, usePlaceOrder, useQuote } from '@/features/pharmacy/pharmacyApi';
import { PharmacyChoice } from '@/features/pharmacy/PharmacyChoice';
import { PrescriptionPicker } from '@/features/pharmacy/PrescriptionPicker';
import { useActiveProfile } from '@/features/profile/profileApi';
import { formatRupees } from '@/lib/money';
import { useSecureScreen } from '@/lib/useSecureScreen';

const PINCODE = /^[1-9]\d{5}$/;
const SHORTEST_ADDRESS = 5;
const LONGEST_ADDRESS = 500;

export default function CartScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { cart } = useCart();
  const { query, chosen } = usePharmacies();
  const profile = useActiveProfile();
  // Not in `Filled`: that is gone as soon as the order has emptied the cart, and its callbacks with it.
  const place = usePlaceOrder();
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      {cart.items.length && chosen && profile.data ? (
        <Filled cart={cart} pharmacy={chosen} address={profile.data.address ?? ''} place={place} />
      ) : (
        <Screen>
          {!cart.items.length ? (
            <>
              <LeftOut cart={cart} />
              <Body>{t('cart.empty')}</Body>
              <Button label={t('cart.search')} onPress={() => router.navigate('/pharmacy')} />
            </>
          ) : (
            <QueryStatus query={chosen ? profile : query} />
          )}
        </Screen>
      )}
    </>
  );
}

const toItems = (items: CartItem[]) =>
  items.map(({ medicine, quantity }) => ({ medicineId: medicine.medicineId, quantity }));

type FilledProps = {
  cart: Cart;
  pharmacy: Pharmacy;
  address: string;
  place: ReturnType<typeof usePlaceOrder>;
};

function Filled({ cart, pharmacy, address: ownAddress, place }: FilledProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const { change } = useCart();
  const [choice, setFulfilment] = useState<'delivery' | 'pickup'>('delivery');
  const [wantsSplit, setWantsSplit] = useState(false);
  const [address, setAddress] = useState(ownAddress);
  const [pincode, setPincode] = useState(/\b[1-9]\d{5}\b/.exec(ownAddress)?.[0] ?? '');
  const ids = useRef<{ for: string; order: string; pickup: string } | null>(null);

  const { branchId } = pharmacy;
  const fulfilment = pharmacy.delivery ? choice : 'pickup';
  const isDelivery = fulfilment === 'delivery';
  const hasPincode = PINCODE.test(pincode);
  const toDeliver = cart.items.filter(({ medicine }) => medicine.availability !== 'pickup-only');
  const toPickUp = cart.items.filter((item) => !toDeliver.includes(item));
  const canSplit = toDeliver.length > 0 && toPickUp.length > 0;
  const isSplit = isDelivery && wantsSplit && canSplit;

  const quote = useQuote(
    isDelivery
      ? hasPincode
        ? { branchId, items: toItems(isSplit ? toDeliver : cart.items), fulfilment, pincode }
        : null
      : { branchId, items: toItems(cart.items), fulfilment },
  );
  const pickupQuote = useQuote(
    isSplit ? { branchId, items: toItems(toPickUp), fulfilment: 'pickup' } : null,
  );
  // While nothing is asked for, the answer to an earlier question may not be shown.
  const main = isDelivery && !hasPincode ? undefined : quote.data;
  const second = isSplit ? pickupQuote.data : undefined;
  const quotes = [main, second].filter((entry) => entry !== undefined);
  const problems = quotes.flatMap((entry) => entry.problems);
  const isPriced = main !== undefined && (!isSplit || second !== undefined);
  const isCurrent = !quote.isPlaceholderData && !pickupQuote.isPlaceholderData;
  const needsPrescription = quotes.some((entry) => entry.prescriptionRequired);
  const hasPrescription = cart.prescriptionIds.length + cart.uploadIds.length > 0;
  const hasAddress = !isDelivery || address.trim().length >= SHORTEST_ADDRESS;
  const canOrder =
    isPriced &&
    isCurrent &&
    !problems.length &&
    hasAddress &&
    (!needsPrescription || hasPrescription);

  const order = () => {
    const body: Omit<NewPharmacyOrder, 'id' | 'pickupOrderId'> = {
      branchId,
      items: toItems(cart.items),
      fulfilment,
      ...(isDelivery ? { pincode, deliveryAddress: address.trim() } : {}),
      prescriptionIds: cart.prescriptionIds,
      uploadIds: cart.uploadIds,
    };
    // The same IDs for every try of the same order, and new ones once something is different.
    const content = JSON.stringify({ body, isSplit });
    if (ids.current?.for !== content) {
      ids.current = { for: content, order: Crypto.randomUUID(), pickup: Crypto.randomUUID() };
    }
    const { order: id, pickup } = ids.current;
    place.mutate(
      { ...body, id, ...(isSplit ? { pickupOrderId: pickup } : {}) },
      {
        onSuccess: ({ orders }) => {
          const [only] = orders;
          if (orders.length === 1 && only) {
            router.replace({ pathname: '/order', params: { id: only.orderId } });
          } else router.replace('/orders');
        },
      },
    );
  };
  const failed =
    isDelivery && !hasPincode ? null : quote.error ? quote : pickupQuote.error ? pickupQuote : null;
  return (
    <Screen
      footer={
        <>
          {place.error ? <Notice tone="danger" text={errorText(t, place.error)} /> : null}
          {isPriced && needsPrescription && !hasPrescription ? (
            <Body>{t('cart.prescriptionMissing')}</Body>
          ) : null}
          <Button
            label={t('cart.order')}
            onPress={order}
            disabled={!canOrder}
            busy={place.isPending}
          />
        </>
      }
    >
      <PharmacyChoice />
      <LeftOut cart={cart} />
      <View>
        <Heading>{t('cart.medicines')}</Heading>
        {cart.items.map(({ medicine, quantity }) => (
          <View key={medicine.medicineId}>
            <MedicineRow
              medicine={medicine}
              quantity={quantity}
              canAdd
              onChange={(packs) => change((current) => setQuantity(current, medicine, packs))}
            />
            {cart.toCheck.includes(medicine.medicineId) ? (
              <Body>{t('cart.checkPacks')}</Body>
            ) : null}
          </View>
        ))}
      </View>
      {pharmacy.delivery ? (
        <>
          <Segmented
            label={t('cart.how')}
            options={(['delivery', 'pickup'] as const).map((value) => ({
              value,
              label: t(`cart.${value}`),
            }))}
            value={fulfilment}
            onChange={(value) => {
              setFulfilment(value);
              setWantsSplit(false);
            }}
          />
          {isDelivery ? (
            <>
              <TextField
                label={t('cart.address')}
                value={address}
                onChangeText={setAddress}
                maxLength={LONGEST_ADDRESS}
                multiline
              />
              <TextField
                label={t('cart.pincode')}
                value={pincode}
                onChangeText={(text) => setPincode(text.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
              />
              <Body muted>{describeTerms(t, pharmacy.delivery)}</Body>
            </>
          ) : null}
        </>
      ) : (
        <Body>{t('cart.pickupOnly')}</Body>
      )}
      {isDelivery ? null : (
        <Body muted>
          {t('cart.pickupAt', { name: shortBranchName(pharmacy.name), address: pharmacy.address })}
        </Body>
      )}
      {problems.map((problem) => (
        <Problem
          key={problem.code}
          problem={problem}
          items={cart.items}
          canSplit={canSplit}
          onPickup={() => setFulfilment('pickup')}
          onSplit={() => setWantsSplit(true)}
        />
      ))}
      {needsPrescription ? <PrescriptionPicker /> : null}
      {failed ? <QueryStatus query={failed} /> : null}
      {main ? (
        <Totals title={isSplit ? t('cart.delivered') : t('cart.total')} quote={main} />
      ) : null}
      {second ? <Totals title={t('cart.pickedUp')} quote={second} /> : null}
      {isSplit ? <Body muted>{t('cart.splitNote')}</Body> : null}
    </Screen>
  );
}

type Translate = ReturnType<typeof useTranslation>['t'];

function describeTerms(t: Translate, terms: NonNullable<Pharmacy['delivery']>): string {
  const { feePaise, freeFromPaise, minimumPaise } = terms;
  return [
    t('cart.fee', { amount: formatRupees(feePaise) }),
    freeFromPaise === null ? null : t('cart.freeFrom', { amount: formatRupees(freeFromPaise) }),
    minimumPaise ? t('cart.minimum', { amount: formatRupees(minimumPaise) }) : null,
  ]
    .filter(Boolean)
    .join(' ');
}

/** What a prescription could not put in the cart. */
function LeftOut({ cart }: { cart: Cart }) {
  const { t } = useTranslation();
  if (!cart.leftOut.length) return null;
  return (
    <Notice
      tone="info"
      text={[
        t('cart.leftOut'),
        ...cart.leftOut.map(({ name, reason }) => `${name}: ${t(`cart.reasons.${reason}`)}`),
      ].join('\n')}
    />
  );
}

type ProblemProps = {
  problem: CartProblem;
  items: CartItem[];
  canSplit: boolean;
  onPickup: () => void;
  onSplit: () => void;
};

/** What has to change before this can be ordered, with the ways to do so. */
function Problem({ problem, items, canSplit, onPickup, onSplit }: ProblemProps) {
  const { t } = useTranslation();
  const { query } = usePharmacies();
  const { change } = useCart();
  const pickup = <Button variant="secondary" label={t('cart.pickUpAll')} onPress={onPickup} />;
  if (problem.code === 'BELOW_MINIMUM_ORDER') {
    const amount = formatRupees(problem.shortfallPaise);
    return (
      <>
        <Notice tone="danger" text={t('cart.problems.BELOW_MINIMUM_ORDER', { amount })} />
        {pickup}
      </>
    );
  }
  if (problem.code === 'OUTSIDE_DELIVERY_AREA') {
    const others = query.data?.filter(({ branchId }) => problem.branchIds.includes(branchId)) ?? [];
    return (
      <>
        <Notice tone="danger" text={t('cart.problems.OUTSIDE_DELIVERY_AREA')} />
        {others.map(({ branchId, name }) => (
          <Button
            key={branchId}
            variant="secondary"
            label={t('cart.orderFrom', { name: shortBranchName(name) })}
            onPress={() => change(() => ({ branchId }))}
          />
        ))}
        {pickup}
      </>
    );
  }
  const names = items
    .filter(({ medicine }) => problem.medicineIds.includes(medicine.medicineId))
    .map(({ medicine }) => medicine.name)
    .join(', ');
  return (
    <>
      <Notice tone="danger" text={t(`cart.problems.${problem.code}`, { names })} />
      {problem.code === 'PICKUP_ONLY_ITEMS' ? (
        <>
          {pickup}
          {canSplit ? (
            <Button variant="secondary" label={t('cart.split')} onPress={onSplit} />
          ) : null}
        </>
      ) : null}
    </>
  );
}

function Totals({ title, quote }: { title: string; quote: CartQuote }) {
  const { t } = useTranslation();
  const { itemsPaise, deliveryFeePaise, totalPaise } = quote;
  const isDelivery = title !== t('cart.pickedUp');
  return (
    <View>
      <Heading>{title}</Heading>
      <DetailRow label={t('cart.medicines')} value={formatRupees(itemsPaise)} />
      {isDelivery ? (
        <DetailRow label={t('cart.deliveryFee')} value={formatRupees(deliveryFeePaise)} />
      ) : null}
      <DetailRow label={t('cart.toPay')} value={formatRupees(totalPaise)} />
    </View>
  );
}
