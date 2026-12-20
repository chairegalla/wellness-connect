import { useTranslation } from 'react-i18next';
import { Alert, Linking } from 'react-native';
import { useAppConfigStore } from '@/features/app-config/appConfigStore';
import { EMERGENCY_PHONE } from '@/lib/config';
import { Button } from './ui/Button';

/** Opens the dialer with the number filled in. Needs neither a session nor the backend. */
export function EmergencyCallButton() {
  const { t } = useTranslation();
  // The hospital can change its number. The one in the app works without ever reaching the backend.
  const phone = useAppConfigStore(({ config }) => config?.emergencyPhone) ?? EMERGENCY_PHONE;

  const call = () => {
    Linking.openURL(`tel:${phone}`).catch(() =>
      Alert.alert(t('emergency.failedTitle'), t('emergency.failedBody', { phone })),
    );
  };

  return (
    <Button
      variant="danger"
      label={t('emergency.call')}
      hint={t('emergency.hint')}
      onPress={call}
    />
  );
}
