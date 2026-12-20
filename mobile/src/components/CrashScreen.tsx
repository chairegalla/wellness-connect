import * as Sentry from '@sentry/react-native';
import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { EmergencyCallButton } from './EmergencyCallButton';
import { Button } from './ui/Button';
import { Body, Screen, Title } from './ui/Screen';

/** Stands in for a screen that crashed, so that none is ever blank. The error itself is reported. */
export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  const { t } = useTranslation();
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <Screen padTop footer={<EmergencyCallButton />}>
      <Title>{t('crash.title')}</Title>
      <Body muted>{t('crash.body')}</Body>
      <Button label={t('common.tryAgain')} onPress={() => void retry()} />
    </Screen>
  );
}
