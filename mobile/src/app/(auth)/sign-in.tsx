import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EmergencyCallButton } from '@/components/EmergencyCallButton';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { requestCode } from '@/features/auth/authApi';
import { errorText } from '@/features/auth/errorText';
import { useRegistrationStore } from '@/features/auth/registration';
import { cleanMobile, toFullMobile } from '@/features/auth/validation';
import { useSessionStore } from '@/store/session';

export default function SignInScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const endedBecause = useSessionStore((state) => state.endedBecause);
  const [digits, setDigits] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);
  const send = useMutation({
    mutationFn: requestCode,
    onSuccess: (_, mobile) => {
      useRegistrationStore.getState().begin(mobile);
      router.push('/verify');
    },
  });

  const submit = () => {
    if (send.isPending) return;
    const mobile = toFullMobile(digits);
    setIsInvalid(!mobile);
    if (mobile) send.mutate(mobile);
  };

  return (
    <Screen padTop footer={<EmergencyCallButton />}>
      <Title>{t('signIn.title')}</Title>
      <Body muted>{t('signIn.intro')}</Body>
      {endedBecause ? <Notice tone="info" text={t(`signIn.${endedBecause}`)} /> : null}
      <TextField
        label={t('signIn.mobile')}
        prefix="+91"
        placeholder={t('signIn.mobilePlaceholder')}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        value={digits}
        onChangeText={(text) => {
          setDigits(cleanMobile(text));
          setIsInvalid(false);
        }}
        onSubmitEditing={submit}
        error={isInvalid ? t('signIn.mobileInvalid') : undefined}
      />
      {send.error ? <Notice tone="danger" text={errorText(t, send.error)} /> : null}
      <Button label={t('common.continue')} onPress={submit} busy={send.isPending} />
      <Body muted>{t('signIn.otpNote')}</Body>
    </Screen>
  );
}
