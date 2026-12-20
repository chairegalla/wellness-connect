import type { Medication } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { ListRow } from '@/components/ui/ListRow';
import { Body, Screen } from '@/components/ui/Screen';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { useMedicines } from '@/features/medicines/medicinesApi';
import { RefillNotice } from '@/features/medicines/RefillNotice';
import { ReminderPermission } from '@/features/medicines/ReminderPermission';
import { TodaysDoses } from '@/features/medicines/TodaysDoses';
import { formatDate } from '@/lib/dates';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

export default function MedicinesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const medicines = useMedicines();
  useRefetchOnFocus(medicines.refetch);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen
        footer={<Button label={t('medicines.add')} onPress={() => router.push('/edit-medicine')} />}
      >
        {medicines.data ? <List medicines={medicines.data} /> : <QueryStatus query={medicines} />}
      </Screen>
    </>
  );
}

function List({ medicines }: { medicines: Medication[] }) {
  const { t } = useTranslation();
  if (medicines.length === 0) return <Body>{t('medicines.none')}</Body>;
  const current = medicines.filter(({ status }) => status !== 'ended');
  const ended = medicines.filter(({ status }) => status === 'ended');
  return (
    <>
      <ReminderPermission medicines={current} />
      <TodaysDoses medicines={current} />
      {current.map((medicine) => (
        <RefillNotice key={medicine.id} medicine={medicine} isNamed />
      ))}
      <Group title={t('medicines.all')} medicines={current} />
      <Group title={t('medicines.over')} medicines={ended} />
    </>
  );
}

function Group({ title, medicines }: { title: string; medicines: Medication[] }) {
  const { t } = useTranslation();
  const router = useRouter();
  if (medicines.length === 0) return null;
  return (
    <View>
      <Heading>{title}</Heading>
      {medicines.map(({ id, name, dosage, frequency, startDate, endDate, status }) => (
        <ListRow
          key={id}
          title={name}
          details={[
            `${dosage} · ${frequency}`,
            status === 'upcoming' ? t('medicines.from', { date: formatDate(startDate) }) : null,
            endDate ? t('medicines.until', { date: formatDate(endDate) }) : null,
          ]}
          onPress={() => router.push({ pathname: '/medicine', params: { id } })}
        />
      ))}
    </View>
  );
}
