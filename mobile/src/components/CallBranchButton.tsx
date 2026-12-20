import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking } from 'react-native';
import { Button } from './ui/Button';
import { Notice } from './ui/Notice';

/** Opens the dialer, or shows the number when the phone has none. */
export function CallBranchButton({ phone }: { phone: string }) {
  const { t } = useTranslation();
  const [hasFailed, setHasFailed] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        label={t('branches.call')}
        hint={t('emergency.hint')}
        onPress={() => {
          setHasFailed(false);
          Linking.openURL(`tel:${phone}`).catch(() => setHasFailed(true));
        }}
      />
      {hasFailed ? <Notice tone="danger" text={t('branches.noDialer', { phone })} /> : null}
    </>
  );
}
