import type { ApiErrorBody, Appointment } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { errorCode } from '@/lib/api';
import { AppointmentRow } from './AppointmentRow';

const CODES = ['BOOKING_LIMIT_REACHED', 'DOCTOR_DAY_LIMIT_REACHED'];

export function isLimitReached(error: unknown): boolean {
  return CODES.includes(errorCode(error) ?? '');
}

type Props = {
  body: ApiErrorBody;
  /** The appointment that the patient tried to move, if any. */
  moving: Appointment | undefined;
  onBack: () => void;
};

/** Why no more can be booked, with the appointments that the patient can change instead. */
export function LimitReached({ body, moving, onBack }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const { code, limit = 0, appointments = [], heldSlots = 0 } = body;
  const isDay = code === 'DOCTOR_DAY_LIMIT_REACHED';
  const [first] = appointments;
  return (
    <>
      <Notice
        tone="danger"
        text={
          isDay ? t('booking.dayLimit', { count: limit }) : t('booking.limit', { count: limit })
        }
      />
      {heldSlots > 0 ? <Notice tone="info" text={t('booking.heldSlot')} /> : null}
      <View>
        {appointments.map((item) => (
          <AppointmentRow key={item.appointmentId} appointment={item} />
        ))}
      </View>
      {isDay && !moving && first?.doctor && first.status === 'confirmed' ? (
        <Button
          label={t('booking.changeThatOne')}
          onPress={() =>
            router.replace({
              pathname: '/book',
              params: { doctorId: first.doctor!.doctorId, appointmentId: first.appointmentId },
            })
          }
        />
      ) : null}
      <Button variant="secondary" label={t('booking.otherTime')} onPress={onBack} />
    </>
  );
}
