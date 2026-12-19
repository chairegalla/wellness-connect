import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Body, Screen } from '@/components/ui/Screen';

/** The patient's own appointments come with section 6. */
export default function AppointmentsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Screen>
      <Body>{t('placeholder.appointments')}</Body>
      <Button label={t('doctors.title')} onPress={() => router.push('/find-doctor')} />
      <Button
        variant="secondary"
        label={t('branches.title')}
        onPress={() => router.push('/branches')}
      />
    </Screen>
  );
}
