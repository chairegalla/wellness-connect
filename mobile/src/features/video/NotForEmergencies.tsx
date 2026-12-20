import { useTranslation } from 'react-i18next';
import { EmergencyCallButton } from '@/components/EmergencyCallButton';
import { Notice } from '@/components/ui/Notice';

/** Has to be shown when a video consultation is booked, and again before joining it. */
export function NotForEmergencies() {
  const { t } = useTranslation();
  return (
    <>
      <Notice tone="danger" text={t('video.notEmergency')} />
      <EmergencyCallButton />
    </>
  );
}
