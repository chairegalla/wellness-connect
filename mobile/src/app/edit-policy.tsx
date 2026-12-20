import type { InsurancePolicy, Insurer } from '@wellness/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import * as Crypto from 'expo-crypto';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm, type Control } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { View, type TextInputProps } from 'react-native';
import { FileField } from '@/components/FileField';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { FieldError, TextField } from '@/components/ui/TextField';
import { errorText } from '@/features/auth/errorText';
import { formatDateInput } from '@/features/auth/validation';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { useInsurers, usePolicies, useSavePolicy } from '@/features/insurance/insuranceApi';
import {
  policySchema,
  toFields,
  toValues,
  type PolicyValues,
} from '@/features/insurance/policyForm';
import { useSecureScreen } from '@/lib/useSecureScreen';

/** Adds a policy, or updates the one whose ID is given. */
export default function EditPolicyScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const policies = usePolicies();
  const insurers = useInsurers();
  const policy = policies.data?.find((entry) => entry.id === id);
  useSecureScreen();
  if (!insurers.data || (id && !policy)) {
    return (
      <Screen>
        {id && policies.data && !policy ? (
          <Body>{t('errors.POLICY_NOT_FOUND')}</Body>
        ) : (
          <QueryStatus query={insurers.data ? policies : insurers} />
        )}
      </Screen>
    );
  }
  return (
    <>
      <ProfileBanner />
      <Form policy={policy} insurers={insurers.data} />
    </>
  );
}

type FormProps = { policy: InsurancePolicy | undefined; insurers: Insurer[] };

function Form({ policy, insurers }: FormProps) {
  const { t } = useTranslation();
  const router = useRouter();
  // The same ID for every try, so that the policy is never added twice.
  const [newId] = useState(() => Crypto.randomUUID());
  // What was there at first: the list may be loaded again while the patient types.
  const [before] = useState(policy);
  const [defaultValues] = useState(() => toValues(policy));
  const save = useSavePolicy(newId, before);
  const { control, handleSubmit } = useForm<PolicyValues>({
    resolver: zodResolver(policySchema(!before)),
    defaultValues,
  });
  const submit = handleSubmit((values) => {
    const fields = toFields(values, before);
    const { front, back } = values;
    if (before && !front && !back && !Object.keys(fields).length) return router.back();
    save.mutate(
      { fields, files: { front, back } },
      {
        onSuccess: ({ id }) =>
          before ? router.back() : router.replace({ pathname: '/policy', params: { id } }),
      },
    );
  });
  return (
    <Screen
      footer={
        <>
          {save.error ? <Notice tone="danger" text={errorText(t, save.error)} /> : null}
          <Button
            label={t('editPolicy.save')}
            onPress={() => void submit()}
            busy={save.isPending}
          />
        </>
      }
    >
      <Controller
        control={control}
        name="insurerId"
        render={({ field: { value, onChange }, fieldState: { error } }) => (
          <InsurerField
            insurers={insurers}
            value={value}
            onChange={onChange}
            error={error && t(error.message as 'editPolicy.insurerRequired')}
          />
        )}
      />
      <Field control={control} name="policyNumber" autoCapitalize="characters" />
      {before ? (
        <Body muted>{t('editPolicy.numberKept', { ending: before.policyNumberEnding })}</Body>
      ) : null}
      <Field control={control} name="holderName" autoCapitalize="words" />
      <Field control={control} name="validFrom" isDate />
      <Field control={control} name="validTo" isDate />
      {(['front', 'back'] as const).map((side) => (
        <Controller
          key={side}
          control={control}
          name={side}
          render={({ field: { value, onChange }, fieldState: { error } }) => (
            <FileField
              label={t(`editPolicy.${side}`)}
              value={value}
              onChange={onChange}
              error={error && t(error.message as 'editPolicy.cardRequired')}
            />
          )}
        />
      ))}
      {before ? <Body muted>{t('editPolicy.cardKept')}</Body> : null}
      <Body muted>{t('editPolicy.next')}</Body>
    </Screen>
  );
}

type InsurerFieldProps = {
  insurers: Insurer[];
  value: string;
  onChange: (id: string) => void;
  error?: string;
};

/** The whole list until one is chosen, and then only that one. */
function InsurerField({ insurers, value, onChange, error }: InsurerFieldProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(!insurers.some(({ insurerId }) => insurerId === value));
  const chosen = insurers.find(({ insurerId }) => insurerId === value);
  const shown = isOpen || !chosen ? insurers : [chosen];
  return (
    <View accessibilityRole="radiogroup">
      <Heading>{t('editPolicy.insurer')}</Heading>
      {shown.map(({ insurerId, name, cashlessBranchIds }) => (
        <Choice
          key={insurerId}
          kind="radio"
          label={name}
          description={cashlessBranchIds.length ? undefined : t('editPolicy.noCashless')}
          checked={insurerId === value}
          onPress={() => {
            onChange(insurerId);
            setIsOpen(false);
          }}
        />
      ))}
      {isOpen || !chosen ? null : (
        <Button
          variant="link"
          label={t('editPolicy.otherInsurer')}
          onPress={() => setIsOpen(true)}
        />
      )}
      <FieldError text={error} />
    </View>
  );
}

type TextName = 'policyNumber' | 'holderName' | 'validFrom' | 'validTo';
type FieldProps = Pick<TextInputProps, 'autoCapitalize'> & {
  control: Control<PolicyValues>;
  name: TextName;
  isDate?: boolean;
};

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
          autoCorrect={false}
          label={t(`editPolicy.${name}`)}
          value={value}
          onBlur={onBlur}
          onChangeText={(text) => onChange(isDate ? formatDateInput(text) : text)}
          error={error && t(error.message as 'editPolicy.tooLong')}
        />
      )}
    />
  );
}
