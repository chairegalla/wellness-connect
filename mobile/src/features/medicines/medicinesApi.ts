import {
  medicationSchema,
  prescriptionImportSchema,
  type Medication,
  type MedicationFields,
} from '@wellness/contracts';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { apiCommand, apiRequest } from '@/lib/api';
import { useSessionStore } from '@/store/session';
import { changedFields } from './medicineForm';
import { dosesQuery, MEDICATIONS_PATH as PATH, medicinesQuery } from './medicineQueries';
import { askPermission } from './phoneReminders';
import { refreshReminders } from './refreshReminders';
import { isReminderOn, useReminderStore } from './reminderStore';
import { statusByDose } from './schedule';

const useActiveProfileId = () => useSessionStore((state) => state.activeProfileId)!;

export function useMedicines() {
  return useQuery(medicinesQuery(useActiveProfileId()));
}

/** How the doses of the active profile stand, with the answers that have not been sent yet. */
export function useDoseStatuses() {
  const { data } = useQuery(dosesQuery(useActiveProfileId()));
  const queue = useReminderStore((state) => state.queue);
  // The IDs of other people's medicines in the queue match nothing on this person's screens.
  return useMemo(() => data && statusByDose([...data, ...queue]), [data, queue]);
}

/** After the list changed. Also after an error: the answer may have been lost on the way. */
async function reload(queryClient: QueryClient, profileId: string): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: medicinesQuery(profileId).queryKey });
  void refreshReminders(queryClient);
}

/** Reminders that the patient just asked for. The phone asks for its permission the first time. */
async function remindOf(medicationIds: string[], isOn: boolean): Promise<void> {
  const { load, choose } = useReminderStore.getState();
  await load();
  await choose(medicationIds, isOn);
  if (isOn) await askPermission().catch(() => undefined);
}

/** Copies the medicines of a prescription to the list. Safe to repeat. */
export function useAddFromPrescription(prescriptionId: string) {
  const queryClient = useQueryClient();
  const profileId = useActiveProfileId();
  return useMutation({
    mutationFn: (confirmAllergyMatch: boolean) =>
      apiRequest(`${PATH}/from-prescription`, prescriptionImportSchema, {
        method: 'POST',
        body: { prescriptionId, confirmAllergyMatch },
        profileId,
      }),
    onSuccess: ({ medications }) =>
      remindOf(
        medications.filter(({ doseTimes }) => doseTimes.length > 0).map(({ id }) => id),
        true,
      ),
    onSettled: () => reload(queryClient, profileId),
  });
}

type Save = { fields: MedicationFields; remind: boolean; confirmAllergyMatch: boolean };

/** Adds a medicine under the new ID, or changes the one that is given. */
export function useSaveMedicine(newId: string, medicine: Medication | undefined) {
  const queryClient = useQueryClient();
  const profileId = useActiveProfileId();
  return useMutation({
    mutationFn: ({ fields, confirmAllergyMatch }: Save) =>
      medicine
        ? apiRequest(`${PATH}/${medicine.id}`, medicationSchema, {
            method: 'PATCH',
            body: { ...changedFields(fields, medicine), confirmAllergyMatch },
            profileId,
          })
        : apiRequest(PATH, medicationSchema, {
            method: 'POST',
            body: { ...fields, id: newId, confirmAllergyMatch },
            profileId,
          }),
    onSuccess: ({ id, doseTimes }, { remind }) => remindOf([id], remind && doseTimes.length > 0),
    onSettled: () => reload(queryClient, profileId),
  });
}

export function useRemoveMedicine(id: string) {
  const queryClient = useQueryClient();
  const profileId = useActiveProfileId();
  return useMutation({
    mutationFn: () => apiCommand(`${PATH}/${id}`, { method: 'DELETE', profileId }),
    onSettled: () => reload(queryClient, profileId),
  });
}

/** Whether this phone reminds of a medicine. Other phones have their own switch. */
export function useReminderSwitch(id: string) {
  const queryClient = useQueryClient();
  const profileId = useActiveProfileId();
  const isOn = useReminderStore(({ choices }) => isReminderOn(choices, id, profileId));
  return {
    isOn,
    toggle: () =>
      void remindOf([id], !isOn)
        .then(() => refreshReminders(queryClient))
        .catch(() => undefined),
  };
}
