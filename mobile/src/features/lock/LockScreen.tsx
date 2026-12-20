import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { EmergencyCallButton } from '@/components/EmergencyCallButton';
import { Button } from '@/components/ui/Button';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { signOut } from '@/features/auth/authApi';
import { useLeaveOnBack } from '@/lib/useLeaveOnBack';
import { ConfirmIdentity } from './ConfirmIdentity';
import { useLockStore } from './lockStore';

const unlock = () => useLockStore.getState().unlock();

/** Covers the whole app until the patient proves who they are. It shows no patient data. */
export function LockScreen() {
  const { t } = useTranslation();
  const leave = useMutation({ mutationFn: () => signOut() });
  useLeaveOnBack();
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
            worksOffline
          />
        </>
      }
    >
      <Title>{t('lock.title')}</Title>
      <Body muted>{t('lock.intro')}</Body>
      <ConfirmIdentity prompt={t('lock.prompt')} onConfirmed={unlock} />
    </Screen>
  );
}
