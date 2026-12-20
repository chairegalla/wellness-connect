import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { signOut } from '@/features/auth/authApi';
import { errorText } from '@/features/auth/errorText';
import { canUseBiometrics, checkBiometrics } from '@/features/lock/biometrics';
import { useLockStore } from '@/features/lock/lockStore';
import { isEasyPin } from '@/features/lock/pin';
import { PinField } from '@/features/lock/PinField';
import { errorCode } from '@/lib/api';

type Step = { name: 'choose' } | { name: 'repeat' | 'biometrics'; pin: string };

/** Shown after signing in. Everyone needs a PIN, because a fingerprint or face can fail. */
export default function LockSetupScreen() {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>({ name: 'choose' });
  const [error, setError] = useState<string>();

  const save = useMutation({
    mutationFn: ({ pin, biometrics }: { pin: string; biometrics: boolean }) =>
      useLockStore.getState().setUp(pin, biometrics),
  });

  const choose = (pin: string) => {
    const isEasy = isEasyPin(pin);
    setError(isEasy ? t('lockSetup.easyPin') : undefined);
    if (!isEasy) setStep({ name: 'repeat', pin });
  };

  const repeat = async (chosen: string, pin: string) => {
    if (pin !== chosen) {
      setError(t('lockSetup.different'));
      setStep({ name: 'choose' });
      return;
    }
    setError(undefined);
    if (await canUseBiometrics()) setStep({ name: 'biometrics', pin });
    else save.mutate({ pin, biometrics: false });
  };

  const turnOnBiometrics = async (pin: string) => {
    const isConfirmed = await checkBiometrics(t('lockSetup.prompt'), t('lockSetup.cancel'));
    setError(isConfirmed ? undefined : t('lockSetup.biometricsFailed'));
    if (isConfirmed) save.mutate({ pin, biometrics: true });
  };

  return (
    <Screen padTop>
      <Title>{t('lockSetup.title')}</Title>
      <Body muted>{t('lockSetup.intro')}</Body>
      {save.error ? <Notice tone="danger" text={errorText(t, save.error)} /> : null}
      {save.error && step.name === 'repeat' ? <Body>{t('lockSetup.repeatToTry')}</Body> : null}
      {errorCode(save.error) === 'STEP_UP_NOT_SET' ? (
        <Button label={t('signOut.action')} onPress={() => void signOut()} />
      ) : null}
      {step.name === 'choose' ? (
        <PinField
          key="choose"
          autoFocus
          label={t('lockSetup.choose')}
          error={error}
          onComplete={choose}
        />
      ) : null}
      {step.name === 'repeat' ? (
        <PinField
          key="repeat"
          autoFocus
          label={t('lockSetup.repeat')}
          onComplete={(pin) => {
            if (!save.isPending) void repeat(step.pin, pin);
          }}
        />
      ) : null}
      {step.name === 'biometrics' ? (
        <>
          <Body>{t('lockSetup.biometrics')}</Body>
          {error ? <Notice tone="danger" text={error} /> : null}
          <Button
            label={t('lockSetup.useBiometrics')}
            onPress={() => void turnOnBiometrics(step.pin)}
            busy={save.isPending}
          />
          <Button
            variant="secondary"
            label={t('lockSetup.pinOnly')}
            onPress={() => save.mutate({ pin: step.pin, biometrics: false })}
            disabled={save.isPending}
          />
        </>
      ) : null}
    </Screen>
  );
}
