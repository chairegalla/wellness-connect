import { useTranslation } from 'react-i18next';
import { Alert, Linking } from 'react-native';
import { EMERGENCY_PHONE } from '@/lib/config';
import { Button } from './ui/Button';

/** Opens the dialer with the number filled in. Needs neither a session nor the backend. */
export function EmergencyCallButton() {
  const { t } = useTranslation();

  const call = () => {
    Linking.openURL(`tel:${EMERGENCY_PHONE}`).catch(() =>
      Alert.alert(
        t('emergency.failedTitle'),
        t('emergency.failedBody', { phone: EMERGENCY_PHONE }),
      ),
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
