import { RELATIONSHIPS, type FamilyApproval } from '@wellness/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { FieldError, TextField } from '@/components/ui/TextField';
import { BranchList } from '@/features/auth/BranchList';
import { CodeForm } from '@/features/auth/CodeForm';
import { errorText } from '@/features/auth/errorText';
import { cleanMobile, formatDateInput, maskMobile } from '@/features/auth/validation';
import { useAddMember, useFamily, type PendingMember } from '@/features/family/familyApi';
import {
  isChild,
  memberSchema,
  toNewMember,
  type MemberValues,
} from '@/features/family/memberForm';
import { errorCode } from '@/lib/api';

/** After these the request cannot succeed as it is, so the patient goes back to the details. */
const FINAL_ERRORS = new Set([
  'RECORD_NEEDS_REVIEW',
  'ALREADY_LINKED',
  'MEMBER_HAS_MOBILE',
  'FAMILY_LIMIT_REACHED',
  'FAMILY_REQUEST_EXPIRED',
]);

type Started = PendingMember & { values: MemberValues };

// Task 15.4 adds the fingerprint or PIN check that has to come before this.
export default function AddFamilyMemberScreen() {
  const router = useRouter();
  const [started, setStarted] = useState<Started | null>(null);
  const [values, setValues] = useState<MemberValues>();
  const [error, setError] = useState<unknown>(null);

  if (!started) {
    return (
      <DetailsForm
        values={values}
        error={error}
        onStarted={(next) => {
          setValues(next.values);
          setError(null);
          setStarted(next);
        }}
      />
    );
  }
  return (
    <Approvals
      started={started}
      onDone={() => router.back()}
      onFailed={(reason) => {
        setError(reason);
        setStarted(null);
      }}
    />
  );
}

type DetailsFormProps = {
  /** What was entered before, when coming back to correct it. */
  values?: MemberValues;
  error: unknown;
  onStarted: (started: Started) => void;
};

function DetailsForm({ values, error: earlierError, onStarted }: DetailsFormProps) {
  const { t } = useTranslation();
  const family = useFamily();
  const { start } = useAddMember();
  const { control, handleSubmit, formState } = useForm({
    resolver: zodResolver(memberSchema),
    defaultValues: values ?? { fullName: '', dateOfBirth: '', mobile: '', isGuardian: false },
  });
  const send = useMutation({
    mutationFn: async (entered: MemberValues) => {
      const person = toNewMember(entered, family.data!.guardianConsentVersion);
      return { ...(await start(person)), values: entered };
    },
    onSuccess: onStarted,
  });
  const [dateOfBirth, fullName] = useWatch({ control, name: ['dateOfBirth', 'fullName'] });
  const addsChild = isChild(dateOfBirth);
  const error = send.isIdle ? earlierError : send.error;

  if (!family.data) {
    return (
      <Screen>
        <QueryStatus query={family} />
      </Screen>
    );
  }
  return (
    <Screen
      footer={
        <>
          {/* The field itself may have been scrolled out of sight. */}
          {formState.isSubmitted && !formState.isValid ? (
            <Notice tone="danger" text={t('details.checkAbove')} />
          ) : null}
          {error ? <Notice tone="danger" text={errorText(t, error)} /> : null}
          <Button
            label={t('addMember.submit')}
            onPress={() => void handleSubmit((entered) => send.mutate(entered))()}
            busy={send.isPending}
          />
        </>
      }
    >
      <Controller
        control={control}
        name="fullName"
        render={({ field, fieldState }) => (
          <TextField
            label={t('details.fullName')}
            placeholder={t('details.fullNameHint')}
            autoCapitalize="words"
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
        name="relationship"
        render={({ field, fieldState }) => (
          <Segmented
            label={t('addMember.relationship')}
            columns={3}
            options={RELATIONSHIPS.map((value) => ({
              value,
              // "Other" is a gender too, and screen readers read both lists.
              label: t(
                value === 'other' ? 'addMember.otherRelative' : `family.relationships.${value}`,
              ),
            }))}
            value={field.value}
            onChange={field.onChange}
            error={fieldState.error?.message && t(fieldState.error.message)}
          />
        )}
      />
      <Controller
        control={control}
        name="mobile"
        render={({ field, fieldState }) => (
          <View style={styles.withHelp}>
            <TextField
              label={t(addsChild ? 'addMember.childMobile' : 'addMember.mobile')}
              prefix="+91"
              keyboardType="phone-pad"
              value={field.value}
              onChangeText={(text) => field.onChange(cleanMobile(text))}
              onBlur={field.onBlur}
              error={fieldState.error?.message && t(fieldState.error.message)}
            />
            <Body muted>{t(addsChild ? 'addMember.childMobileHelp' : 'addMember.mobileHelp')}</Body>
          </View>
        )}
      />
      <Controller
        control={control}
        name="branchId"
        render={({ field }) => (
          <BranchList
            label={t('addMember.branch')}
            help={t('addMember.branchHelp')}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      />
      {addsChild ? (
        <Controller
          control={control}
          name="isGuardian"
          render={({ field, fieldState }) => (
            <View>
              <Choice
                kind="checkbox"
                label={t('addMember.guardian', {
                  name: fullName.trim() || t('addMember.thisChild'),
                })}
                checked={field.value}
                onPress={() => field.onChange(!field.value)}
              />
              <FieldError text={fieldState.error?.message && t(fieldState.error.message)} />
            </View>
          )}
        />
      ) : null}
    </Screen>
  );
}

type ApprovalsProps = {
  started: Started;
  onDone: () => void;
  onFailed: (reason: unknown) => void;
};

/** Collects the codes of everyone who has to approve, one after the other. */
function Approvals({ started, onDone, onFailed }: ApprovalsProps) {
  const { t } = useTranslation();
  const { requestId, values } = started;
  const { approve, sendCode } = useAddMember();
  const [approval, setApproval] = useState(started.approval);
  /** The next person to approve, whose code has not been sent yet. */
  const [upcoming, setUpcoming] = useState<FamilyApproval | null>(null);
  const [isVerified, setIsVerified] = useState(false);
  const send = useMutation({
    mutationFn: () => sendCode(requestId),
    onSuccess: () => {
      setApproval(upcoming!);
      setUpcoming(null);
    },
    onError: (error) => {
      if (FINAL_ERRORS.has(errorCode(error) ?? '')) onFailed(error);
    },
  });
  const name = values.fullName.trim();

  const confirm = async (code: string) => {
    try {
      const next = await approve(requestId, isVerified ? undefined : code);
      if (next) setUpcoming(next);
      else onDone();
    } catch (error) {
      const reason = errorCode(error) ?? '';
      if (FINAL_ERRORS.has(reason)) onFailed(error);
      // The code was right. Adding the person can be tried again without another one.
      else if (reason === 'HOSPITAL_UNAVAILABLE') setIsVerified(true);
      throw error;
    }
  };

  if (upcoming) {
    return (
      <Screen>
        <Body>{t('addMember.nextApproval', { mobile: maskMobile(upcoming.mobile), name })}</Body>
        {send.error ? <Notice tone="danger" text={errorText(t, send.error)} /> : null}
        <Button
          label={t('addMember.sendCode')}
          onPress={() => send.mutate()}
          busy={send.isPending}
        />
      </Screen>
    );
  }
  const isOwn = approval.approver === 'you';
  return (
    <CodeForm
      key={approval.approver}
      mobile={approval.mobile}
      intro={t(isOwn ? 'addMember.confirmIntro' : 'addMember.approveIntro', { name })}
      footnote={isOwn ? undefined : t('addMember.approveNote')}
      submitLabel={t('addMember.approve')}
      sendCode={() => sendCode(requestId)}
      confirm={confirm}
      isVerified={isVerified}
    >
      <Button variant="link" label={t('addMember.back')} onPress={() => onFailed(null)} />
    </CodeForm>
  );
}

const styles = StyleSheet.create({ withHelp: { gap: 6 } });
