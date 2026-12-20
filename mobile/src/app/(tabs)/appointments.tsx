import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { Body, Screen } from '@/components/ui/Screen';
import { AppointmentRow } from '@/features/appointments/AppointmentRow';
import { useAppointments } from '@/features/appointments/appointmentsApi';

export default function AppointmentsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const appointments = useAppointments();
  const { data, refetch } = appointments;

  // The tab stays open in the background, while the hospital can change an appointment.
  useFocusEffect(
    useCallback(() => {
      void refetch({ cancelRefetch: false });
    }, [refetch]),
  );

  return (
    <Screen>
      <Button label={t('doctors.title')} onPress={() => router.push('/find-doctor')} />
      <Button
        variant="secondary"
        label={t('branches.title')}
        onPress={() => router.push('/branches')}
      />
      {data ? (
        <>
          <Heading>{t('appointments.upcoming')}</Heading>
          {data.upcoming.length ? (
            <View>
              {data.upcoming.map((item) => (
                <AppointmentRow key={item.appointmentId} appointment={item} />
              ))}
            </View>
          ) : (
            <Body muted>{t('appointments.noUpcoming')}</Body>
          )}
          {data.past.length ? (
            <>
              <Heading>{t('appointments.past')}</Heading>
              <View>
                {data.past.map((item) => (
                  <AppointmentRow key={item.appointmentId} appointment={item} isPast />
                ))}
              </View>
            </>
          ) : null}
        </>
      ) : (
        <QueryStatus query={appointments} />
      )}
    </Screen>
  );
}
