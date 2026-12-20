import {
  alternativesSchema,
  appointmentListSchema,
  appointmentSchema,
  bookingSchema,
  changedToInPersonSchema,
  type AcceptMove,
  type Appointment,
  type AppointmentList,
  type NewBooking,
  type Reschedule,
} from '@wellness/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { profileKey, useActiveProfileQuery } from '@/features/profile/profileQuery';
import { apiRequest } from '@/lib/api';
import { VIDEO_VISIT } from '@/features/video/videoApi';
import { useSessionStore } from '@/store/session';

const PATH = '/v1/appointments';
const NAME = 'appointments';

/** The appointments of the active profile. */
export function useAppointments() {
  return useActiveProfileQuery(NAME, PATH, appointmentListSchema);
}

/** Other times for one that the hospital cancelled. */
export function useAlternatives(appointmentId: string) {
  return useActiveProfileQuery(
    `alternatives ${appointmentId}`,
    `${PATH}/${encodeURIComponent(appointmentId)}/alternatives`,
    alternativesSchema,
  );
}

/** Changes the list at once. The fresh list from the hospital follows. */
function withAppointment(list: AppointmentList, changed: Appointment): AppointmentList {
  const others = (items: Appointment[]) =>
    items.filter((item) => item.appointmentId !== changed.appointmentId);
  const upcoming = others(list.upcoming);
  const past = others(list.past);
  if (changed.status === 'cancelled') return { upcoming, past: [changed, ...past] };
  return {
    upcoming: [...upcoming, changed].sort(
      (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
    ),
    past,
  };
}

function useAppointmentCache() {
  const queryClient = useQueryClient();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  const key = profileKey(profileId, NAME);
  return {
    profileId,
    save: (appointment: Appointment) => {
      queryClient.setQueryData<AppointmentList>(
        key,
        (list) => list && withAppointment(list, appointment),
      );
      // It may have been missed by the doctor before, and must not look like that any more.
      void queryClient.resetQueries({ queryKey: profileKey(profileId, VIDEO_VISIT) });
    },
    /** Also after an error: the answer may have been lost after the hospital made the change. */
    refresh: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      // Other times are free now.
      void queryClient.invalidateQueries({ queryKey: ['doctors'] });
    },
  };
}

export function useBook() {
  const { profileId, save, refresh } = useAppointmentCache();
  return useMutation({
    mutationFn: (body: NewBooking) =>
      apiRequest(PATH, bookingSchema, { method: 'POST', body, profileId }),
    onSuccess: (booking) => {
      if (booking.status === 'booked') save(booking.appointment);
    },
    onSettled: refresh,
  });
}

export function useReschedule() {
  const { profileId, save, refresh } = useAppointmentCache();
  return useMutation({
    mutationFn: ({ appointmentId, ...body }: Reschedule & { appointmentId: string }) =>
      apiRequest(`${PATH}/${encodeURIComponent(appointmentId)}/reschedule`, appointmentSchema, {
        method: 'POST',
        body,
        profileId,
      }),
    onSuccess: save,
    onSettled: refresh,
  });
}

/** Turns a video consultation into a visit in person. The video fee is refunded. */
export function useChangeToInPerson() {
  const { profileId, save, refresh } = useAppointmentCache();
  return useMutation({
    mutationFn: ({ appointmentId, ...body }: Reschedule & { appointmentId: string }) =>
      apiRequest(
        `${PATH}/${encodeURIComponent(appointmentId)}/in-person`,
        changedToInPersonSchema,
        { method: 'POST', body, profileId },
      ),
    onSuccess: ({ appointment }) => save(appointment),
    onSettled: refresh,
  });
}

export function useCancel() {
  const { profileId, save, refresh } = useAppointmentCache();
  return useMutation({
    mutationFn: (appointmentId: string) =>
      apiRequest(`${PATH}/${encodeURIComponent(appointmentId)}/cancel`, appointmentSchema, {
        method: 'POST',
        profileId,
      }),
    onSuccess: save,
    onSettled: refresh,
  });
}

/** Agrees to the time that the hospital moved it to. */
export function useAcceptMove() {
  const { profileId, save, refresh } = useAppointmentCache();
  return useMutation({
    mutationFn: ({ appointmentId, ...body }: AcceptMove & { appointmentId: string }) =>
      apiRequest(`${PATH}/${encodeURIComponent(appointmentId)}/accept`, appointmentSchema, {
        method: 'POST',
        body,
        profileId,
      }),
    onSuccess: save,
    onSettled: refresh,
  });
}
