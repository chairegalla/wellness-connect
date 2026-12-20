import type { Appointment, DoctorProfile } from '@wellness/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Chips } from '@/components/ui/Chips';
import { DetailRow, Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Segmented } from '@/components/ui/Segmented';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { useFeature } from '@/features/app-config/appConfigStore';
import {
  useAppointments,
  useBook,
  useChangeToInPerson,
  useReschedule,
} from '@/features/appointments/appointmentsApi';
import { isLimitReached, LimitReached } from '@/features/appointments/LimitReached';
import { describePlace } from '@/features/appointments/describe';
import { errorText } from '@/features/auth/errorText';
import { useDoctor } from '@/features/doctors/doctorsApi';
import { daysWithSlots, sessionsOn } from '@/features/doctors/slots';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { useStartPayment } from '@/features/payments/paymentsApi';
import { NotForEmergencies } from '@/features/video/NotForEmergencies';
import { ApiError } from '@/lib/api';
import {
  formatDateTime,
  formatSlotDay,
  formatSlotTime,
  formatTime,
  hospitalDay,
} from '@/lib/dates';
import { formatRupees } from '@/lib/money';
import { useSessionStore } from '@/store/session';

type Slot = DoctorProfile['slots'][number];
type PayWhen = 'now' | 'at-branch';

/** Chooses a time with a doctor, for a new appointment or to move the one with `appointmentId`. */
export default function BookScreen() {
  const { t } = useTranslation();
  const { doctorId, appointmentId, slotId, to } = useLocalSearchParams<{
    doctorId: string;
    appointmentId?: string;
    /** A time that is chosen already. */
    slotId?: string;
    /** Moves a video consultation to a visit in person. */
    to?: 'in-person';
  }>();
  const doctor = useDoctor(doctorId);
  const appointments = useAppointments();
  const moving = appointments.data?.upcoming.find((item) => item.appointmentId === appointmentId);
  const missing = doctor.data ? (appointmentId && !moving ? appointments : null) : doctor;
  return (
    <>
      <ProfileBanner />
      {doctor.data && !missing ? (
        // A new start for another doctor or appointment.
        <SlotPicker
          key={`${doctorId} ${appointmentId} ${slotId} ${to}`}
          doctor={doctor.data}
          moving={moving}
          toInPerson={to === 'in-person'}
          slotId={slotId}
        />
      ) : (
        <Screen>
          {missing === appointments && appointments.data ? (
            <Body>{t('errors.APPOINTMENT_NOT_FOUND')}</Body>
          ) : (
            <QueryStatus query={missing ?? doctor} />
          )}
        </Screen>
      )}
    </>
  );
}

type PickerProps = {
  doctor: DoctorProfile;
  moving: Appointment | undefined;
  toInPerson: boolean;
  slotId: string | undefined;
};

function SlotPicker({ doctor, moving, toInPerson, slotId: firstChoice }: PickerProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const book = useBook();
  const reschedule = useReschedule();
  const inPerson = useChangeToInPerson();
  const checkout = useStartPayment();
  const [chosen, setChosen] = useState<Slot | undefined>(() =>
    doctor.slots.find((slot) => slot.slotId === firstChoice),
  );
  const [chosenDay, setChosenDay] = useState(chosen && hospitalDay(chosen.startsAt));

  const { doctorId } = doctor;
  const { error: refusal, reset } = moving ? (toInPerson ? inPerson : reschedule) : book;
  const error = refusal ?? checkout.error;
  const isPending = [reschedule, inPerson, book, checkout].some((change) => change.isPending);
  // Otherwise, an appointment keeps its consultation type when it is moved.
  const mode = toInPerson ? 'in-person' : moving?.mode;
  const slots = mode ? doctor.slots.filter((slot) => slot.mode === mode) : doctor.slots;
  const days = daysWithSlots(slots);
  const day = days.find((item) => item.day === chosenDay)?.day ?? days[0]?.day;
  const isTaken = error instanceof ApiError && error.code === 'SLOT_TAKEN';
  const nextSlots = (isTaken && error.body?.nextSlots) || [];

  const choose = (slot: Slot | undefined) => {
    setChosen(slot);
    if (!isTaken) reset();
    checkout.reset();
  };
  const finish = (
    id: string,
    done: 'booked' | 'moved' | 'in-person',
    feeDuePaise: number | null = null,
  ) => {
    // Going back from here leads to the tabs, not to the chosen time.
    if (router.canDismiss()) router.dismissAll();
    router.push({
      pathname: '/appointment',
      params: { id, done, ...(feeDuePaise ? { feeDuePaise: String(feeDuePaise) } : {}) },
    });
  };
  const confirm = ({ slotId, branchId, mode }: Slot, payment: PayWhen) => {
    // The time is lost, so it may not stay chosen below the times that are still free.
    const onError = (failure: Error) => {
      if (failure instanceof ApiError && failure.code === 'SLOT_TAKEN') setChosen(undefined);
    };
    if (moving) {
      const { appointmentId } = moving;
      if (toInPerson) {
        inPerson.mutate(
          { appointmentId, branchId, slotId },
          {
            onSuccess: ({ feeDuePaise }) => finish(appointmentId, 'in-person', feeDuePaise),
            onError,
          },
        );
        return;
      }
      reschedule.mutate(
        { appointmentId, branchId, slotId },
        { onSuccess: () => finish(appointmentId, 'moved'), onError },
      );
      return;
    }
    book.mutate(
      { doctorId, branchId, mode, slotId, ...(mode === 'in-person' ? { payment } : {}) },
      {
        onSuccess: (booking) => {
          if (booking.status === 'awaiting-payment') {
            // The slot is held for this patient until it is paid, or for a few minutes.
            checkout.mutate({ purpose: 'APPOINTMENT', targetId: booking.holdId });
            return;
          }
          finish(booking.appointment.appointmentId, 'booked', booking.feeDuePaise);
        },
        onError,
      },
    );
  };

  if (error instanceof ApiError && error.body && isLimitReached(error)) {
    return (
      <Screen>
        <LimitReached
          body={error.body}
          moving={moving}
          onBack={() => {
            setChosen(undefined);
            reset();
          }}
        />
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        chosen ? (
          <Summary
            doctor={doctor}
            slot={chosen}
            isMoving={Boolean(moving)}
            isNewFee={toInPerson}
            error={isTaken ? null : error}
            isPending={isPending}
            onConfirm={(payment) => confirm(chosen, payment)}
          />
        ) : null
      }
    >
      <View>
        <Title>{doctor.name}</Title>
        <Body>{doctor.specialty}</Body>
      </View>
      {moving ? (
        <DetailRow label={t('booking.currentTime')} value={formatDateTime(moving.startsAt)} />
      ) : null}
      {isTaken ? (
        <Notice tone="danger" text={t(nextSlots.length ? 'booking.takenNext' : 'booking.taken')} />
      ) : null}
      {nextSlots.length ? (
        <Chips
          label={t('booking.nextTimes')}
          options={nextSlots.map((slot) => ({
            value: slot.slotId,
            label: formatSlotTime(t, slot.startsAt),
          }))}
          value={chosen?.slotId}
          onChange={(id) => choose(nextSlots.find((slot) => slot.slotId === id))}
        />
      ) : null}
      {day ? (
        <>
          <Chips
            label={t('doctor.day')}
            options={days.map((item) => ({
              value: item.day,
              label: formatSlotDay(t, item.first.startsAt),
            }))}
            value={day}
            onChange={(value) => {
              setChosenDay(value);
              choose(undefined);
            }}
          />
          {sessionsOn(day, slots).map(({ branchId, mode, slots: free }) => (
            <Chips
              key={`${branchId} ${mode}`}
              label={describePlace(
                t,
                mode,
                doctor.branches.find((branch) => branch.branchId === branchId),
              )}
              options={free.map((slot) => ({
                value: slot.slotId,
                label: formatTime(slot.startsAt),
              }))}
              value={chosen?.slotId}
              onChange={(id) => choose(free.find((slot) => slot.slotId === id))}
            />
          ))}
        </>
      ) : (
        <Body>{t('doctors.noSlot')}</Body>
      )}
    </Screen>
  );
}

type SummaryProps = {
  doctor: DoctorProfile;
  slot: Slot;
  isMoving: boolean;
  /** Moving it, the fee is still paid as it is for a new visit. */
  isNewFee: boolean;
  error: Error | null;
  isPending: boolean;
  onConfirm: (payment: PayWhen) => void;
};

/** What the patient agrees to, with the fee. */
function Summary(props: SummaryProps) {
  const { doctor, slot, isMoving, isNewFee, error, isPending, onConfirm } = props;
  const { t } = useTranslation();
  const member = useSessionStore((state) => state.activeMember);
  const { branchId, mode, startsAt } = slot;
  const branch = doctor.branches.find((item) => item.branchId === branchId);
  const fee = doctor.fees.find((item) => item.branchId === branchId && item.mode === mode);
  const amount = fee && formatRupees(fee.amountPaise);
  const [chosenPayment, setPayment] = useState<PayWhen>('at-branch');
  const hasPayments = useFeature('payments');
  // A video consultation is always paid for first.
  const payment = mode === 'video' ? 'now' : hasPayments ? chosenPayment : 'at-branch';
  const canChoose = mode === 'in-person' && !isMoving && hasPayments && amount;
  // Nobody could pay for it.
  const isBlocked = mode === 'video' && !isMoving && !hasPayments;
  const paysNow = payment === 'now' && !isMoving;
  return (
    <>
      <Heading>{t(isMoving ? 'booking.newTime' : 'booking.summary')}</Heading>
      <View>
        <DetailRow label={t('booking.for')} value={member?.fullName ?? t('family.you')} />
        <DetailRow label={t('appointments.time')} value={formatDateTime(startsAt)} />
        <DetailRow label={t('appointments.place')} value={describePlace(t, mode, branch)} />
        {amount ? (
          <DetailRow
            label={t('doctors.fee')}
            value={
              paysNow || (isMoving && !isNewFee) ? amount : t('booking.payAtBranch', { amount })
            }
          />
        ) : null}
      </View>
      {canChoose ? (
        <Segmented
          label={t('booking.payWhen')}
          options={[
            { value: 'at-branch', label: t('booking.atBranch') },
            { value: 'now', label: t('booking.now') },
          ]}
          value={payment}
          onChange={setPayment}
        />
      ) : null}
      {isNewFee ? <Body muted>{t('video.feeBack')}</Body> : null}
      {mode === 'video' ? <NotForEmergencies /> : null}
      {isBlocked ? <Notice tone="info" text={t('booking.videoOff')} /> : null}
      {paysNow && !isBlocked ? <Body muted>{t('booking.held')}</Body> : null}
      {error ? <Notice tone="danger" text={errorText(t, error)} /> : null}
      <Button
        label={t(
          isMoving ? 'booking.confirmMove' : paysNow ? 'booking.continueToPay' : 'booking.confirm',
        )}
        onPress={() => onConfirm(payment)}
        busy={isPending}
        disabled={isBlocked}
      />
    </>
  );
}
