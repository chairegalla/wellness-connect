import type { Medicine } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { Body, Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { setQuantity } from '@/features/pharmacy/cartStore';
import { MedicineRow } from '@/features/pharmacy/MedicineRow';
import { OrderRow } from '@/features/pharmacy/OrderRow';
import {
  SHORTEST_SEARCH,
  useCart,
  useMedicineSearch,
  useOrders,
  usePharmacies,
} from '@/features/pharmacy/pharmacyApi';
import { PharmacyChoice } from '@/features/pharmacy/PharmacyChoice';
import { useDebounced } from '@/lib/useDebounced';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

const LONGEST_SEARCH = 100;
const TYPING_PAUSE_MS = 400;

export default function PharmacyScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { query, chosen } = usePharmacies();
  const { cart } = useCart();
  const [text, setText] = useState('');
  const packs = cart.items.reduce((sum, { quantity }) => sum + quantity, 0);
  useSecureScreen();
  return (
    <Screen
      footer={
        packs ? (
          <Button
            label={t('pharmacy.openCart', { count: packs })}
            onPress={() => router.push('/cart')}
          />
        ) : null
      }
    >
      {chosen ? (
        <>
          <PharmacyChoice />
          <TextField
            label={t('pharmacy.search')}
            value={text}
            onChangeText={setText}
            maxLength={LONGEST_SEARCH}
            autoCorrect={false}
            returnKeyType="search"
          />
          <Results branchId={chosen.branchId} text={text.trim()} />
        </>
      ) : query.data ? (
        <Body>{t('pharmacy.none')}</Body>
      ) : (
        <QueryStatus query={query} />
      )}
      {text.trim() ? null : <OpenOrders />}
      <Button
        variant="secondary"
        label={t('pharmacy.prescriptions')}
        onPress={() => router.navigate('/records')}
      />
      <Button
        variant="secondary"
        label={t('pharmacy.orders')}
        onPress={() => router.push('/orders')}
      />
    </Screen>
  );
}

function Results({ branchId, text }: { branchId: string; text: string }) {
  const { t } = useTranslation();
  const { cart, change } = useCart();
  const settled = useDebounced(text, TYPING_PAUSE_MS);
  const search = useMedicineSearch(branchId, settled);
  if (text.length < SHORTEST_SEARCH) return null;
  if (!search.data) return <QueryStatus query={search} />;
  if (!search.data.length) return <Body>{t('pharmacy.noResults', { text: settled })}</Body>;
  const quantityOf = ({ medicineId }: Medicine) =>
    cart.items.find(({ medicine }) => medicine.medicineId === medicineId)?.quantity ?? 0;
  return (
    <View>
      {search.data.map((medicine) => (
        <MedicineRow
          key={medicine.medicineId}
          medicine={medicine}
          quantity={quantityOf(medicine)}
          canAdd={medicine.inStock && medicine.availability !== 'counter-only'}
          onChange={(quantity) => change((current) => setQuantity(current, medicine, quantity))}
        />
      ))}
    </View>
  );
}

function OpenOrders() {
  const { t } = useTranslation();
  const orders = useOrders();
  useRefetchOnFocus(orders.refetch);
  if (!orders.data) return <QueryStatus query={orders} />;
  if (!orders.data.open.length) return null;
  return (
    <View>
      <Heading>{t('pharmacy.openOrders')}</Heading>
      {orders.data.open.map((order) => (
        <OrderRow key={order.orderId} order={order} />
      ))}
    </View>
  );
}
