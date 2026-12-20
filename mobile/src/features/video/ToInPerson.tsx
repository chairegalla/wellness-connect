import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';

/** Chooses a time for a visit in person with the same doctor, in place of a video consultation. */
export function ToInPerson({ doctorId, id }: { doctorId: string; id: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      label={t('video.toInPerson')}
      onPress={() =>
        router.push({ pathname: '/book', params: { doctorId, appointmentId: id, to: 'in-person' } })
      }
    />
  );
}
