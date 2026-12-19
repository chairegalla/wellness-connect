import type { FamilyMember } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { CodeForm } from '@/features/auth/CodeForm';
import { errorText } from '@/features/auth/errorText';
import { cleanMobile, toFullMobile } from '@/features/auth/validation';
import { useAdultConsent, useFamily } from '@/features/family/familyApi';
import { formatDayOf } from '@/lib/dates';

/** Asks a family member who was added as a child, and is 18 now, to agree to the access. */
export default function AdultConsentScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const family = useFamily();
  const { sendCode, approve } = useAdultConsent(id);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const member = family.data?.members.find((one) => one.id === id);

  if (!family.data) {
    return (
      <Screen>
        <QueryStatus query={family} />
      </Screen>
    );
  }
  // Also while the screen closes after the member has agreed.
  if (!member?.adultConsent) {
    return (
      <Screen>
        <Body>{t('adultConsent.notNeeded')}</Body>
        <Button label={t('common.ok')} onPress={() => router.back()} />
      </Screen>
    );
  }
  if (!sentTo) return <NumberForm member={member} sendCode={sendCode} onSent={setSentTo} />;
  return (
    <CodeForm
      mobile={sentTo}
      intro={t('adultConsent.codeIntro', { name: member.fullName })}
      footnote={t('addMember.approveNote')}
      submitLabel={t('adultConsent.submit')}
      sendCode={async () => {
        await sendCode(sentTo);
      }}
      confirm={async (code) => {
        await approve(code);
        router.back();
      }}
    >
      <Button variant="link" label={t('changeMobile.useAnother')} onPress={() => setSentTo(null)} />
    </CodeForm>
  );
}

type NumberFormProps = {
  member: FamilyMember;
  /** Returns the number the code went to. */
  sendCode: (mobile: string) => Promise<string>;
  onSent: (mobile: string) => void;
};

function NumberForm({ member, sendCode, onSent }: NumberFormProps) {
  const { t } = useTranslation();
  const [digits, setDigits] = useState(() => cleanMobile(member.adultConsent?.mobile ?? ''));
  const [isInvalid, setIsInvalid] = useState(false);
  const send = useMutation({ mutationFn: sendCode, onSuccess: onSent });
  const name = member.fullName;
  const dueAt = member.adultConsent?.dueAt;

  const submit = () => {
    if (send.isPending) return;
    const mobile = toFullMobile(digits);
    setIsInvalid(!mobile);
    if (mobile) send.mutate(mobile);
  };

  return (
    <Screen>
      <Body>{t('adultConsent.intro', { name })}</Body>
      <Body muted>
        {dueAt
          ? t('adultConsent.deadline', { date: formatDayOf(dueAt) })
          : t('adultConsent.noDeadlineYet')}
      </Body>
      <TextField
        label={t('adultConsent.mobile', { name })}
        prefix="+91"
        placeholder={t('signIn.mobilePlaceholder')}
        keyboardType="phone-pad"
        value={digits}
        onChangeText={(text) => {
          setDigits(cleanMobile(text));
          setIsInvalid(false);
        }}
        onSubmitEditing={submit}
        error={isInvalid ? t('signIn.mobileInvalid') : undefined}
      />
      {send.error ? <Notice tone="danger" text={errorText(t, send.error)} /> : null}
      <Button label={t('adultConsent.sendCode')} onPress={submit} busy={send.isPending} />
    </Screen>
  );
}
