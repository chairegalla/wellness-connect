import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { EmergencyCallButton } from '@/components/EmergencyCallButton';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { Screen } from '@/components/ui/Screen';
import { useFeature } from '@/features/app-config/appConfigStore';
import { UpdateSuggestion } from '@/features/app-config/UpdateSuggestion';
import { AppointmentRow } from '@/features/appointments/AppointmentRow';
import { useAppointments } from '@/features/appointments/appointmentsApi';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';

export default function HomeScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const hasPharmacy = useFeature('pharmacy');
  const hasRecords = useFeature('records');
  return (
    <Screen>
      <EmergencyCallButton />
      <UpdateSuggestion />
      <NextAppointment />
      <Heading>{t('home.quickActions')}</Heading>
      <Button label={t('home.book')} onPress={() => router.push('/find-doctor')} />
      {hasPharmacy ? (
        <Button
          variant="secondary"
          label={t('home.orderMedicines')}
          onPress={() => router.navigate('/pharmacy')}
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
