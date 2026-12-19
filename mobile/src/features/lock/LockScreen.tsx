import { useMutation } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler } from 'react-native';
import { EmergencyCallButton } from '@/components/EmergencyCallButton';
import { Button } from '@/components/ui/Button';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { signOut } from '@/features/auth/authApi';
import { checkBiometrics } from './biometrics';
import { useLockStore } from './lockStore';
import { PinField } from './PinField';

/** Covers the whole app until the patient proves who they are. It shows no patient data. */
export function LockScreen() {
  const { t } = useTranslation();
  const usesBiometrics = useLockStore((state) => state.lock?.usesBiometrics ?? false);
  const pin = useMutation({
    mutationFn: (digits: string) => useLockStore.getState().unlockWithPin(digits),
  });
  const leave = useMutation({ mutationFn: () => signOut() });

  const askBiometrics = useCallback(async () => {
    if (await checkBiometrics(t('lock.prompt'), t('lock.usePin'))) useLockStore.getState().unlock();
  }, [t]);

  useEffect(() => {
    if (usesBiometrics) void askBiometrics();
  }, [usesBiometrics, askBiometrics]);

  useEffect(() => {
    // Otherwise the back button would act on the hidden screen behind this one.
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => listener.remove();
  }, []);

  const triesLeft = pin.data ?? null;
  return (
    <Screen
      padTop
      footer={
        <>
          <EmergencyCallButton />
          <Button
            variant="link"
            label={t('lock.signOut')}
            onPress={() => leave.mutate()}
            busy={leave.isPending}
          />
        </>
      }
    >
      <Title>{t('lock.title')}</Title>
      <Body muted>{t('lock.intro')}</Body>
      {usesBiometrics ? (
        <Button label={t('lock.useBiometrics')} onPress={() => void askBiometrics()} />
      ) : null}
      <PinField
        label={t('lock.pin')}
        autoFocus={!usesBiometrics}
        onComplete={(digits) => {
          if (!pin.isPending && !leave.isPending) pin.mutate(digits);
        }}
        error={
          triesLeft !== null && !pin.isPending
            ? t('lock.wrongPin', { count: triesLeft })
            : undefined
        }
      />
    </Screen>
  );
}
