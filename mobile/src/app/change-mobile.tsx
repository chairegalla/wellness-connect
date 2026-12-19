import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { CodeForm } from '@/features/auth/CodeForm';
import { errorText } from '@/features/auth/errorText';
import { cleanMobile, maskMobile, toFullMobile } from '@/features/auth/validation';
import { requestMobileChange, useChangeMobile, useOwnProfile } from '@/features/profile/profileApi';

// Task 15.4 adds the fingerprint or PIN check that has to come before this.
export default function ChangeMobileScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const changeMobile = useChangeMobile();
  const [mobile, setMobile] = useState<string | null>(null);

  if (!mobile) return <NumberForm onSent={setMobile} />;
  return (
    <CodeForm
      mobile={mobile}
      submitLabel={t('changeMobile.submit')}
      sendCode={() => requestMobileChange(mobile)}
      confirm={async (code) => {
        await changeMobile(mobile, code);
        router.back();
      }}
    >
      <Button variant="link" label={t('changeMobile.useAnother')} onPress={() => setMobile(null)} />
    </CodeForm>
  );
}

function NumberForm({ onSent }: { onSent: (mobile: string) => void }) {
  const { t } = useTranslation();
  const current = useOwnProfile().data?.mobile;
  const [digits, setDigits] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);
  const send = useMutation({ mutationFn: requestMobileChange });

  const submit = () => {
    if (send.isPending) return;
    const mobile = toFullMobile(digits);
    setIsInvalid(!mobile);
    if (mobile) send.mutate(mobile, { onSuccess: () => onSent(mobile) });
  };

  return (
    <Screen>
      {current ? <Body>{t('changeMobile.current', { mobile: maskMobile(current) })}</Body> : null}
      <Body muted>{t('changeMobile.intro')}</Body>
      <TextField
        label={t('changeMobile.newMobile')}
        prefix="+91"
        placeholder={t('signIn.mobilePlaceholder')}
        autoFocus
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
      <Button label={t('changeMobile.sendCode')} onPress={submit} busy={send.isPending} />
    </Screen>
  );
}
