import { zodResolver } from '@hookform/resolvers/zod';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { TextField } from '@/components/ui/TextField';
import { BranchList } from '@/features/auth/BranchList';
import { useRegistrationStore } from '@/features/auth/registration';
import { Steps } from '@/features/auth/Steps';
import { detailsSchema, formatDateInput } from '@/features/auth/validation';

export default function DetailsScreen() {
  // Kept from the first render: registering clears the store just before this screen closes.
  const [isVerified] = useState(() => Boolean(useRegistrationStore.getState().verificationToken));
  return isVerified ? <DetailsForm /> : <Redirect href="/sign-in" />;
}

function DetailsForm() {
  const { t } = useTranslation();
  const router = useRouter();
  const [saved] = useState(() => useRegistrationStore.getState().details);
  const { control, handleSubmit, formState } = useForm({
    resolver: zodResolver(detailsSchema),
    defaultValues: saved ?? { fullName: '', dateOfBirth: '' },
  });

  const submit = handleSubmit((details) => {
    useRegistrationStore.getState().setDetails(details);
    router.push('/consent');
  });

  return (
    <Screen
      footer={
        <>
          {/* The field itself may have been scrolled out of sight. */}
          {formState.isSubmitted && !formState.isValid ? (
            <Notice tone="danger" text={t('details.checkAbove')} />
          ) : null}
          <Button label={t('common.continue')} onPress={() => void submit()} />
        </>
      }
    >
      <Steps current="details" />
      {saved ? null : <Notice tone="info" text={t('details.newNumber')} />}
      <Controller
        control={control}
        name="fullName"
        render={({ field, fieldState }) => (
          <TextField
            label={t('details.fullName')}
            placeholder={t('details.fullNameHint')}
            autoCapitalize="words"
            autoComplete="name"
            maxLength={100}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            error={fieldState.error?.message && t(fieldState.error.message)}
          />
        )}
      />
      <Controller
        control={control}
        name="dateOfBirth"
        render={({ field, fieldState }) => (
          <TextField
            label={t('details.dateOfBirth')}
            placeholder="DD/MM/YYYY"
            keyboardType="number-pad"
            value={field.value}
            onChangeText={(text) => field.onChange(formatDateInput(text))}
            onBlur={field.onBlur}
            error={fieldState.error?.message && t(fieldState.error.message)}
          />
        )}
      />
      <Body muted>{t('details.matchNote')}</Body>
      <Controller
        control={control}
        name="gender"
        render={({ field, fieldState }) => (
          <Segmented
            label={t('details.gender')}
            options={(['female', 'male', 'other'] as const).map((value) => ({
              value,
              label: t(`details.${value}`),
            }))}
            value={field.value}
            onChange={field.onChange}
            error={fieldState.error?.message && t(fieldState.error.message)}
          />
        )}
      />
      <Controller
        control={control}
        name="branchId"
        render={({ field }) => (
          <BranchList
            label={t('details.branch')}
            help={t('details.branchHelp')}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
    </Screen>
  );
}
