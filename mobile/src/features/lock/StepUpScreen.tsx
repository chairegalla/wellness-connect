import { stepUpTokenSchema, type StepUpProof } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { signOut } from '@/features/auth/authApi';
import { apiRequest, errorCode } from '@/lib/api';
import { useStepUpStore } from '@/lib/stepUp';
import { ConfirmIdentity } from './ConfirmIdentity';

const cancel = () => useStepUpStore.getState().cancel();

/** Covers the app before a sensitive action, until the server has checked who this is. */
export function StepUpScreen() {
  const { t } = useTranslation();
  const { mutate, error, isPending } = useMutation({
    mutationFn: (proof: StepUpProof) =>
      apiRequest('/v1/auth/step-up', stepUpTokenSchema, { method: 'POST', body: proof }),
    onSuccess: ({ token, expiresInSeconds }) =>
      useStepUpStore.getState().confirm(token, expiresInSeconds),
  });
  const confirm = useCallback((proof: StepUpProof) => mutate(proof), [mutate]);

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      cancel();
      return true;
    });
    return () => listener.remove();
  }, []);

  return (
    <Screen
      padTop
      footer={<Button variant="link" label={t('stepUp.cancel')} onPress={cancel} worksOffline />}
    >
      <Title>{t('stepUp.title')}</Title>
      <Body muted>{t('stepUp.intro')}</Body>
      {error ? <Notice tone="danger" text={errorText(t, error)} /> : null}
      {errorCode(error) === 'STEP_UP_NOT_SET' ? (
        <Button label={t('signOut.action')} onPress={() => void signOut()} />
      ) : isPending ? (
        <Body>{t('stepUp.checking')}</Body>
      ) : (
        <ConfirmIdentity prompt={t('stepUp.title')} onConfirmed={confirm} asksAtOnce={!error} />
      )}
    </Screen>
  );
}
