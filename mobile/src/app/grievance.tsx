import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { DetailRow } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { useAppConfigStore } from '@/features/app-config/appConfigStore';
import { PRIVACY_URL } from '@/lib/config';

export default function GrievanceScreen() {
  const { t } = useTranslation();
  const officer = useAppConfigStore(({ config }) => config?.grievanceOfficer);
  const [hasFailed, setHasFailed] = useState(false);
  const open = (url: string) => {
    setHasFailed(false);
    Linking.openURL(url).catch(() => setHasFailed(true));
  };
  return (
    <Screen>
      <Body>{t(officer ? 'grievance.intro' : 'grievance.unknown')}</Body>
      {officer ? (
        <>
          <View>
            <DetailRow label={t('grievance.name')} value={officer.name} />
            <DetailRow label={t('grievance.email')} value={officer.email} />
            <DetailRow
              label={t('grievance.response')}
              value={t('grievance.days', { count: officer.responseDays })}
            />
          </View>
          <Button label={t('grievance.write')} onPress={() => open(`mailto:${officer.email}`)} />
        </>
      ) : null}
      <Button variant="link" label={t('grievance.policy')} onPress={() => open(PRIVACY_URL)} />
      {hasFailed ? <Notice tone="danger" text={t('grievance.failed')} /> : null}
    </Screen>
  );
}
