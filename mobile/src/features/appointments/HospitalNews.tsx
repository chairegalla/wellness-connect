import type { Appointment } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { formatSlotTime } from '@/lib/dates';
import { useAcceptMove, useAlternatives } from './appointmentsApi';

/** The hospital moved the appointment, and the patient has to say whether the new time is fine. */
export function MovedByHospital({ appointment }: { appointment: Appointment }) {
  const { t } = useTranslation();
  const accept = useAcceptMove();
  const { appointmentId, startsAt, hospitalChange } = appointment;
  return (
    <>
      <Notice tone="info" text={t(`appointments.movedBy.${hospitalChange!.reason}`)} />
      {accept.error ? <Notice tone="danger" text={errorText(t, accept.error)} /> : null}
      <Button
        label={t('appointments.accept')}
        onPress={() => accept.mutate({ appointmentId, startsAt })}
        busy={accept.isPending}
      />
    </>
  );
}

/** Other times, after the hospital cancelled the appointment. */
export function Alternatives({ appointment }: { appointment: Appointment }) {
  const { t } = useTranslation();
  const router = useRouter();
  const alternatives = useAlternatives(appointment.appointmentId);
  const { data } = alternatives;
  if (!data) return <QueryStatus query={alternatives} />;

  const { sameDoctor, otherDoctors } = data;
  const name = appointment.doctor?.name;
  const options = [
    ...(appointment.doctor && name
      ? sameDoctor.map((slot) => ({ slot, name, doctorId: appointment.doctor!.doctorId }))
      : []),
    ...otherDoctors.map(({ doctor, nextSlot }) => ({
      slot: nextSlot,
      name: doctor.name,
      doctorId: doctor.doctorId,
    })),
  ];
  return (
    <>
      <Heading>{t('appointments.otherTimes')}</Heading>
      {options.length === 0 ? <Body>{t('appointments.noOtherTimes')}</Body> : null}
      {options.map((option) => (
        <Button
          key={option.slot.slotId}
          variant="secondary"
          label={`${formatSlotTime(t, option.slot.startsAt)} · ${option.name}`}
          onPress={() =>
            router.push({
              pathname: '/book',
              params: { doctorId: option.doctorId, slotId: option.slot.slotId },
            })
          }
        />
      ))}
    </>
  );
}
