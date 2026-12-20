import type { Appointment } from '@wellness/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CallBranchButton } from '@/components/CallBranchButton';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { DetailRow } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { useAppointments, useCancel } from '@/features/appointments/appointmentsApi';
import { useFeature } from '@/features/app-config/appConfigStore';
import {
  describePlace,
  describeState,
  doctorName,
  isInTimeToChange,
} from '@/features/appointments/describe';
import { Alternatives, MovedByHospital } from '@/features/appointments/HospitalNews';
import { errorText } from '@/features/auth/errorText';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { ToInPerson } from '@/features/video/ToInPerson';
import { useVideoVisit } from '@/features/video/videoApi';
import { errorCode } from '@/lib/api';
import { formatDateTime } from '@/lib/dates';
import { formatRupees } from '@/lib/money';

type Params = {
  id: string;
  /** Set right after booking or moving it, to confirm that. */
  done?: 'booked' | 'moved' | 'in-person';
  feeDuePaise?: string;
};

export default function AppointmentScreen() {
  const { t } = useTranslation();
  const { id, done, feeDuePaise } = useLocalSearchParams<Params>();
  const appointments = useAppointments();
  const { data } = appointments;
  const appointment = data && findAppointment([...data.upcoming, ...data.past], id);
  const fee = Number(feeDuePaise);
  return (
    <>
      <ProfileBanner />
      <Screen>
        {appointment ? (
          <>
            {done && appointment.status === 'confirmed' ? (
              <Notice
                tone="info"
                text={
                  done !== 'moved' && fee > 0
                    ? t(`appointments.${done}WithFee`, { fee: formatRupees(fee) })
                    : t(`appointments.${done}`)
                }
              />
            ) : null}
            <Details appointment={appointment} />
          </>
        ) : data ? (
          <Body>{t('errors.APPOINTMENT_NOT_FOUND')}</Body>
        ) : (
          <QueryStatus query={appointments} />
        )}
      </Screen>
    </>
  );
}

function findAppointment(items: Appointment[], id: string): Appointment | undefined {
  return items.find((item) => item.appointmentId === id);
}

function Details({ appointment }: { appointment: Appointment }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { appointmentId, status, mode, startsAt, endsAt, doctor, branch, refund } = appointment;
  const now = new Date().getTime();
  const isOver = Date.parse(endsAt) <= now;
  const state = describeState(t, appointment, isOver);
  const hasVideo = useFeature('telehealth');
  const isOpen = status === 'confirmed' || status === 'checked-in';
  const isOpenVideo = mode === 'video' && isOpen;
  const { data } = useVideoVisit(appointmentId, isOpenVideo);
  // What was loaded before it was changed or cancelled does not count any more.
  const visit = isOpenVideo ? data : undefined;
  const isMissed = visit?.state === 'missed-by-doctor';
  const canPrepare = visit?.state === 'early' || visit?.state === 'open';
  const isWaiting = !isOver && isOpen;
  const isCancelledByHospital = appointment.hospitalChange?.kind === 'cancelled';
  const needsOtherTimes = isCancelledByHospital && Date.parse(startsAt) > now;
  return (
    <>
      <View>
        <Title>{doctorName(t, appointment)}</Title>
        {doctor ? <Body>{doctor.specialty}</Body> : null}
      </View>
      <View>
        <DetailRow label={t('appointments.time')} value={formatDateTime(startsAt)} />
        <DetailRow label={t('appointments.place')} value={describePlace(t, mode, branch)} />
        {branch && mode === 'in-person' ? (
          <DetailRow label={t('appointments.address')} value={branch.address} />
        ) : null}
        {state ? <DetailRow label={t('appointments.status')} value={state} /> : null}
        {refund ? (
          <DetailRow
            label={t('appointments.refund')}
            value={t(`appointments.refunds.${refund.status}`, {
              amount: formatRupees(refund.amountPaise),
            })}
          />
        ) : null}
        <DetailRow label={t('appointments.bookingId')} value={appointmentId} />
      </View>
      {mode === 'video' && !hasVideo && isWaiting ? (
        <>
          <Notice tone="info" text={t('appointments.videoOff')} />
          {branch ? <CallBranchButton phone={branch.phone} /> : null}
        </>
      ) : null}
      {hasVideo && canPrepare ? (
        <Button
          label={t(visit.state === 'open' ? 'video.join' : 'video.prepare')}
          onPress={() => router.push({ pathname: '/video-visit', params: { id: appointmentId } })}
        />
      ) : null}
      {isMissed ? <Notice tone="danger" text={t('video.missed')} /> : null}
      {status === 'confirmed' && (!isOver || isMissed) ? (
        <Changes appointment={appointment} isMissed={isMissed} />
      ) : null}
      {needsOtherTimes ? <Alternatives appointment={appointment} /> : null}
      {doctor && (status === 'no-show' || status === 'cancelled') ? (
        <Button
          label={t('appointments.bookAgain')}
          onPress={() => router.push({ pathname: '/book', params: { doctorId: doctor.doctorId } })}
        />
      ) : null}
    </>
  );
}

type ChangesProps = {
  appointment: Appointment;
  /** The doctor did not join the video consultation. It can be changed without a time limit. */
  isMissed: boolean;
};

function Changes({ appointment, isMissed }: ChangesProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const [isAsking, setIsAsking] = useState(false);
  const cancel = useCancel();
  const { appointmentId, doctor, branch } = appointment;
  const isInTime = isMissed || isInTimeToChange(appointment);
  // The patient did not choose the new time, so it can be cancelled until it starts.
  const isMoved = appointment.hospitalChange?.kind === 'moved';

  if ((!isInTime && !isMoved) || errorCode(cancel.error) === 'TOO_LATE_TO_CHANGE') {
    return (
      <>
        <Notice tone="info" text={t('errors.TOO_LATE_TO_CHANGE')} />
        {branch ? <CallBranchButton phone={branch.phone} /> : null}
      </>
    );
  }
  if (isAsking) {
    return (
      <>
        <Notice tone="danger" text={t('appointments.cancelWarning')} />
        {cancel.error ? <Notice tone="danger" text={errorText(t, cancel.error)} /> : null}
        <Button
          variant="danger"
          label={t('appointments.cancelConfirm')}
          onPress={() => cancel.mutate(appointmentId)}
          busy={cancel.isPending}
        />
        <Button
          label={t('appointments.keep')}
          onPress={() => setIsAsking(false)}
          disabled={cancel.isPending}
        />
      </>
    );
  }
  return (
    <>
      {isMoved ? <MovedByHospital appointment={appointment} /> : null}
      {doctor && isInTime ? (
        <Button
          variant="secondary"
          label={t('appointments.reschedule')}
          onPress={() =>
            router.push({
              pathname: '/book',
              params: { doctorId: doctor.doctorId, appointmentId },
            })
          }
        />
      ) : null}
      {doctor && isMissed ? <ToInPerson doctorId={doctor.doctorId} id={appointmentId} /> : null}
      <Button variant="danger" label={t('appointments.cancel')} onPress={() => setIsAsking(true)} />
    </>
  );
}
