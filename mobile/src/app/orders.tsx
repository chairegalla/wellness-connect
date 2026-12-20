import type { PharmacyOrder } from '@wellness/contracts';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Heading } from '@/components/ui/DetailRow';
import { Body, Screen } from '@/components/ui/Screen';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { OrderRow } from '@/features/pharmacy/OrderRow';
import { useOrders } from '@/features/pharmacy/pharmacyApi';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

export default function OrdersScreen() {
  const { t } = useTranslation();
  const orders = useOrders();
  useRefetchOnFocus(orders.refetch);
  useSecureScreen();
  const { open = [], past = [] } = orders.data ?? {};
  return (
    <>
      <ProfileBanner />
      <Screen>
        {orders.data ? null : <QueryStatus query={orders} />}
        {orders.data && !open.length && !past.length ? <Body muted>{t('order.none')}</Body> : null}
        <Group title={t('pharmacy.openOrders')} orders={open} />
        <Group title={t('order.past')} orders={past} />
      </Screen>
    </>
  );
}

function Group({ title, orders }: { title: string; orders: PharmacyOrder[] }) {
  if (!orders.length) return null;
  return (
    <View>
      <Heading>{title}</Heading>
      {orders.map((order) => (
        <OrderRow key={order.orderId} order={order} />
      ))}
    </View>
  );
}
