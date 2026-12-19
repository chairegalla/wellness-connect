import { zodResolver } from '@hookform/resolvers/zod';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { TextField } from '@/components/ui/TextField';
import { useBranches } from '@/features/auth/authApi';
import { useRegistrationStore } from '@/features/auth/registration';
import { Steps } from '@/features/auth/Steps';
import { detailsSchema, formatDateInput } from '@/features/auth/validation';
import { colors } from '@/lib/theme';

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
        render={({ field }) => <BranchList value={field.value} onChange={field.onChange} />}
      />
    </Screen>
  );
}

type BranchListProps = { value: string | undefined; onChange: (id: string | undefined) => void };

function BranchList({ value, onChange }: BranchListProps) {
  const { t } = useTranslation();
  const branches = useBranches();
  return (
    <View>
      <Text style={styles.label}>{t('details.branch')}</Text>
      <Body muted>{t('details.branchHelp')}</Body>
      {branches.isPending ? <Body muted>{t('details.branchesLoading')}</Body> : null}
      {branches.isError ? (
        <View style={styles.failed}>
          <Notice tone="info" text={t('details.branchesFailed')} />
          <Button
            variant="link"
            label={t('common.tryAgain')}
            onPress={() => void branches.refetch()}
            busy={branches.isFetching}
          />
        </View>
      ) : null}
      {branches.data?.map(({ branchId, name, city }) => (
        <Choice
          key={branchId}
          kind="radio"
          label={name}
          description={city}
          checked={branchId === value}
          // Tapping the chosen branch again goes back to not choosing one.
          onPress={() => onChange(branchId === value ? undefined : branchId)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  failed: { marginTop: 8 },
});
