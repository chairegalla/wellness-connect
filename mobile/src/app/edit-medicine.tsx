import type { Medication } from '@wellness/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm, useWatch, type Control } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { TextInputProps } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { errorText } from '@/features/auth/errorText';
import { formatDateInput } from '@/features/auth/validation';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { AllergyWarning } from '@/features/medicines/AllergyWarning';
import {
  medicineSchema,
  toFields,
  toValues,
  type MedicineValues,
} from '@/features/medicines/medicineForm';
import { useMedicines, useSaveMedicine } from '@/features/medicines/medicinesApi';
import { isReminderOn, useReminderStore } from '@/features/medicines/reminderStore';
import { TimesField } from '@/features/medicines/TimesField';
import { ApiError } from '@/lib/api';
import { useSecureScreen } from '@/lib/useSecureScreen';
import { useSessionStore } from '@/store/session';

/** Adds a medicine, or changes the one whose ID is given. */
export default function EditMedicineScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const medicines = useMedicines();
  const medicine = medicines.data?.find((entry) => entry.id === id);
  useSecureScreen();
  if (id && !medicine) {
    return (
      <Screen>
        {medicines.data ? <Body>{t('medicines.gone')}</Body> : <QueryStatus query={medicines} />}
      </Screen>
    );
  }
  return (
    <>
      <ProfileBanner />
      <Form medicine={medicine} />
    </>
  );
}

function Form({ medicine }: { medicine: Medication | undefined }) {
  const { t } = useTranslation();
  const router = useRouter();
  const profileId = useSessionStore((state) => state.activeProfileId);
  // The same ID for every try, so that the medicine is never added twice.
  const [newId] = useState(() => Crypto.randomUUID());
  const save = useSaveMedicine(newId, medicine);
  const [defaultValues] = useState(() =>
    toValues(
      medicine,
      !medicine || isReminderOn(useReminderStore.getState().choices, medicine.id, profileId),
    ),
  );
  const { control, handleSubmit } = useForm<MedicineValues>({
    resolver: zodResolver(medicineSchema),
    defaultValues,
  });
  const isReminded = useWatch({ control, name: 'doseTimes' }).length > 0;

  const submit = (confirmAllergyMatch: boolean) =>
    void handleSubmit((values) =>
      save.mutate(
        { fields: toFields(t, values, medicine), remind: values.remind, confirmAllergyMatch },
        { onSuccess: () => router.back() },
      ),
    )();

  const { error, isPending, variables } = save;
  const matches =
    error instanceof ApiError && error.code === 'ALLERGY_MATCH' && error.body?.matches;
  if (matches || (isPending && variables.confirmAllergyMatch)) {
    return (
      <Screen>
        <AllergyWarning
          matches={matches || []}
          onConfirm={() => submit(true)}
          onCancel={save.reset}
          isPending={isPending}
        />
      </Screen>
    );
  }
  return (
    <Screen
      footer={
        <>
          {error ? <Notice tone="danger" text={errorText(t, error)} /> : null}
          <Button label={t('editProfile.save')} onPress={() => submit(false)} busy={isPending} />
        </>
      }
    >
      <Field control={control} name="name" autoCapitalize="sentences" />
      <Field control={control} name="dosage" placeholder={t('editMedicine.dosageExample')} />
      <Controller
        control={control}
        name="doseTimes"
        render={({ field: { value, onChange } }) => (
          <TimesField value={value} onChange={onChange} />
        )}
      />
      {isReminded ? (
        <Controller
          control={control}
          name="remind"
          render={({ field: { value, onChange } }) => (
            <Choice
              kind="checkbox"
              label={t('medicines.remind')}
              checked={value}
              onPress={() => onChange(!value)}
            />
          )}
        />
      ) : null}
      <Field control={control} name="startDate" isDate />
      <Field control={control} name="endDate" isDate />
      <Field control={control} name="instructions" multiline />
      <Body muted>{t('editMedicine.supplyIntro')}</Body>
      <Field control={control} name="unitsPerDose" keyboardType="decimal-pad" />
      <Field control={control} name="unitsRemaining" keyboardType="decimal-pad" />
    </Screen>
  );
}

type TextName = Exclude<keyof MedicineValues, 'doseTimes' | 'remind'>;
type FieldProps = Pick<
  TextInputProps,
  'autoCapitalize' | 'keyboardType' | 'multiline' | 'placeholder'
> & { control: Control<MedicineValues>; name: TextName; isDate?: boolean };

function Field({ control, name, isDate, ...input }: FieldProps) {
  const { t } = useTranslation();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field: { value, onBlur, onChange }, fieldState: { error } }) => (
        <TextField
          {...input}
          {...(isDate ? { keyboardType: 'number-pad', placeholder: 'DD/MM/YYYY' } : {})}
          label={t(`editMedicine.${name}`)}
          value={value}
          onBlur={onBlur}
          onChangeText={(text) => onChange(isDate ? formatDateInput(text) : text)}
          error={error && t(error.message as 'editMedicine.tooLong')}
        />
      )}
    />
  );
}
