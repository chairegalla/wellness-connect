import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { APP_VERSION, STORE_URL } from '@/lib/config';
import { isOlder, useAppConfigStore } from './appConfigStore';

/** Shown until the patient dismisses it, and again for the next recommended version. */
export function UpdateSuggestion() {
  const { t } = useTranslation();
  const recommended = useAppConfigStore(({ config }) => config?.recommendedVersion);
  const dismissed = useAppConfigStore((state) => state.dismissedVersion);
  if (!recommended || recommended === dismissed || !isOlder(APP_VERSION, recommended)) return null;
  return (
    <View>
      <Notice tone="info" text={t('update.suggestion')} />
      <Button
        variant="link"
        label={t('update.open')}
        onPress={() => void Linking.openURL(STORE_URL).catch(() => undefined)}
      />
      <Button
        variant="link"
        label={t('update.later')}
        onPress={() => useAppConfigStore.getState().dismissUpdate()}
      />
    </View>
  );
}
