import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Linking } from 'react-native';
import { EmergencyCallButton } from '@/components/EmergencyCallButton';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { STORE_URL } from '@/lib/config';
import { formatSlotTime } from '@/lib/dates';
import { useLeaveOnBack } from '@/lib/useLeaveOnBack';
import { useAppConfigStore, type Gate } from './appConfigStore';

/** Replaces the whole app while it may not be used. An emergency call is always possible. */
export function GateScreen({ gate }: { gate: Gate }) {
  useLeaveOnBack();
  return gate === 'update' ? <UpdateRequired /> : <Maintenance />;
}

function UpdateRequired() {
  const { t } = useTranslation();
  const store = useMutation({ mutationFn: () => Linking.openURL(STORE_URL) });
  return (
    <Screen padTop footer={<EmergencyCallButton />}>
      <Title>{t('update.requiredTitle')}</Title>
      <Body muted>{t('update.requiredBody')}</Body>
      {store.error ? <Notice tone="danger" text={t('update.storeFailed')} /> : null}
      <Button label={t('update.open')} onPress={() => store.mutate()} />
    </Screen>
  );
}

function Maintenance() {
  const { t } = useTranslation();
  const endsAt = useAppConfigStore(({ config }) => config?.maintenance?.endsAt);
  const check = useMutation({ mutationFn: () => useAppConfigStore.getState().refresh() });
  return (
    <Screen padTop footer={<EmergencyCallButton />}>
      <Title>{t('maintenance.title')}</Title>
      <Body muted>
        {endsAt
          ? t('maintenance.until', { time: formatSlotTime(t, endsAt) })
          : t('maintenance.unknownEnd')}
      </Body>
      {check.data === false && !check.isPending ? (
        <Notice tone="danger" text={t('errors.network')} />
      ) : null}
      <Button
        variant="secondary"
        label={t('common.tryAgain')}
        onPress={() => check.mutate()}
        busy={check.isPending}
      />
    </Screen>
  );
}
