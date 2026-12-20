import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { EmergencyCallButton } from '@/components/EmergencyCallButton';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { ListRow } from '@/components/ui/ListRow';
import { Screen } from '@/components/ui/Screen';
import { useFeature } from '@/features/app-config/appConfigStore';
import { UpdateSuggestion } from '@/features/app-config/UpdateSuggestion';
import { AppointmentRow } from '@/features/appointments/AppointmentRow';
import { useAppointments } from '@/features/appointments/appointmentsApi';
import { NewReports } from '@/features/home/NewReports';
import { useMedicines } from '@/features/medicines/medicinesApi';
import { TodaysDoses } from '@/features/medicines/TodaysDoses';
import { useBills, useDeposits } from '@/features/payments/paymentsApi';
import { OrderRow } from '@/features/pharmacy/OrderRow';
import { useOrders } from '@/features/pharmacy/pharmacyApi';
import { formatRupees } from '@/lib/money';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';

export default function HomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const hasPharmacy = useFeature('pharmacy');
  const hasRecords = useFeature('records');
  const hasMedicines = useFeature('medications');
  const hasPayments = useFeature('payments');
  return (
    <Screen>
      <EmergencyCallButton />
      <UpdateSuggestion />
      <NextAppointment />
      {hasMedicines ? <MedicinesToday /> : null}
      {hasRecords ? <NewReports /> : null}
      {hasPharmacy ? <OpenOrders /> : null}
      {hasPayments ? <AmountDue /> : null}
      <Heading>{t('home.quickActions')}</Heading>
      <Button label={t('home.book')} onPress={() => router.push('/find-doctor')} />
      {hasPharmacy ? (
        <Button
          variant="secondary"
          label={t('home.orderMedicines')}
          onPress={() => router.navigate('/pharmacy')}
        />
      ) : null}
      {hasMedicines ? (
        <Button
          variant="secondary"
          label={t('medicines.title')}
          onPress={() => router.push('/medicines')}
        />
      ) : null}
      {hasRecords ? (
        <Button
          variant="secondary"
          label={t('home.records')}
          onPress={() => router.navigate('/records')}
        />
      ) : null}
    </Screen>
  );
}

/** Nothing at all when there is none: an empty card would only take up space. */
function NextAppointment() {
  const { t } = useTranslation();
  const appointments = useAppointments();
  useRefetchOnFocus(appointments.refetch);
  if (!appointments.data) return <QueryStatus query={appointments} />;
  const next = appointments.data.upcoming[0];
  if (!next) return null;
  return (
    <View>
      <Heading>{t('home.nextAppointment')}</Heading>
      <AppointmentRow appointment={next} />
    </View>
  );
}

/** The medicines screen says so when they cannot be loaded. */
function MedicinesToday() {
  const medicines = useMedicines();
  useRefetchOnFocus(medicines.refetch);
  return medicines.data ? <TodaysDoses medicines={medicines.data} /> : null;
}

/** The pharmacy says so when they cannot be loaded. */
function OpenOrders() {
  const { t } = useTranslation();
  const orders = useOrders();
  useRefetchOnFocus(orders.refetch);
  if (!orders.data?.open.length) return null;
  return (
    <View>
      <Heading>{t('home.openOrders')}</Heading>
      {orders.data.open.map((order) => (
        <OrderRow key={order.orderId} order={order} />
      ))}
    </View>
  );
}

/** All open bills and deposit requests together. Like everything here, only when there are any. */
function AmountDue() {
  const { t } = useTranslation();
  const router = useRouter();
  const bills = useBills();
  const deposits = useDeposits();
  useRefetchOnFocus(bills.refetch);
  useRefetchOnFocus(deposits.refetch);
  // The bills screen says so when they cannot be loaded.
  const due = [...(bills.data?.outstanding ?? []), ...(deposits.data?.deposits ?? [])].filter(
    ({ duePaise }) => duePaise > 0,
  );
  if (due.length === 0) return null;
  const total = due.reduce((sum, { duePaise }) => sum + duePaise, 0);
  return (
    <View>
      <Heading>{t('home.amountDue')}</Heading>
      <ListRow
        title={formatRupees(total)}
        details={[t('home.billCount', { count: due.length })]}
        onPress={() => router.push('/bills')}
      />
    </View>
  );
}
