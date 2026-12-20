import type { Medication } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { useFeature } from '@/features/app-config/appConfigStore';
import { useDoseStatuses } from './medicinesApi';
import { daysOfSupply, lowSupplyAt } from './schedule';

/** Only for a medicine that runs out within 3 days, before its course is over. */
export function RefillNotice({ medicine, isNamed }: { medicine: Medication; isNamed?: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const statuses = useDoseStatuses();
  const hasPharmacy = useFeature('pharmacy');
  const now = Date.now();
  const days = daysOfSupply(medicine);
  // `lowSupplyAt` is also now when only the dose that is due is missing from a low supply.
  const isLow =
    statuses !== undefined &&
    days !== null &&
    medicine.status === 'active' &&
    lowSupplyAt(medicine, statuses, now) === now;
  if (!isLow) return null;
  const count = Math.floor(days);
  const { name } = medicine;
  return (
    <>
      <Notice
        tone="danger"
        text={isNamed ? t('medicines.lowNamed', { name, count }) : t('medicines.low', { count })}
      />
      {hasPharmacy ? (
        <Button
          label={isNamed ? t('medicines.orderNamed', { name }) : t('medicines.orderNow')}
          onPress={() => router.navigate('/pharmacy')}
        />
      ) : null}
    </>
  );
}
