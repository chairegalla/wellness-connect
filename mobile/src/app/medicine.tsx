import type { Medication } from '@wellness/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { DetailRow } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { AdherenceChart } from '@/features/medicines/AdherenceChart';
import {
  useDoseStatuses,
  useMedicines,
  useReminderSwitch,
  useRemoveMedicine,
} from '@/features/medicines/medicinesApi';
import { RefillNotice } from '@/features/medicines/RefillNotice';
import { ReminderPermission } from '@/features/medicines/ReminderPermission';
import { adherenceOf } from '@/features/medicines/schedule';
import { formatClock, formatDate } from '@/lib/dates';
import { useSecureScreen } from '@/lib/useSecureScreen';

export default function MedicineScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const medicines = useMedicines();
  const medicine = medicines.data?.find((entry) => entry.id === id);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>
        {medicine ? (
          <Details medicine={medicine} />
        ) : medicines.data ? (
          <Body>{t('medicines.gone')}</Body>
        ) : (
          <QueryStatus query={medicines} />
        )}
      </Screen>
    </>
  );
}

function Details({ medicine }: { medicine: Medication }) {
  const { t } = useTranslation();
  const router = useRouter();
  const statuses = useDoseStatuses();
  const reminder = useReminderSwitch(medicine.id);
  const { id, name, dosage, frequency, doseTimes, startDate, endDate, unitsRemaining } = medicine;
  const adherence = statuses && adherenceOf(id, statuses, Date.now());
  const canRemind = medicine.status !== 'ended' && doseTimes.length > 0;
  return (
    <>
      <View>
        <Title>{name}</Title>
        {medicine.allergyConfirmed ? <Body muted>{t('medicines.allergyConfirmed')}</Body> : null}
      </View>
      <View>
        <DetailRow label={t('medicines.dose')} value={dosage} />
        <DetailRow
          label={t('medicines.howOften')}
          value={[frequency, doseTimes.map(formatClock).join(', ')].filter(Boolean).join(' · ')}
        />
        {medicine.instructions ? (
          <DetailRow label={t('medicines.instructions')} value={medicine.instructions} />
        ) : null}
        <DetailRow
          label={t('medicines.course')}
          value={
            endDate
              ? t('medicines.fromTo', { from: formatDate(startDate), to: formatDate(endDate) })
              : t('medicines.fromOn', { from: formatDate(startDate) })
          }
        />
        {unitsRemaining !== null && medicine.unitsPerDose !== null ? (
          <DetailRow label={t('medicines.left')} value={String(unitsRemaining)} />
        ) : null}
      </View>
      <RefillNotice medicine={medicine} />
      {canRemind ? (
        <>
          <Choice
            kind="checkbox"
            label={t('medicines.remind')}
            checked={reminder.isOn}
            onPress={reminder.toggle}
          />
          <ReminderPermission medicines={[medicine]} />
        </>
      ) : null}
      {adherence ? <AdherenceChart adherence={adherence} /> : null}
      <Button
        variant="secondary"
        label={t('medicines.edit')}
        onPress={() => router.push({ pathname: '/edit-medicine', params: { id } })}
      />
      <Remove id={id} />
    </>
  );
}

/** Asks first: the medicine cannot be brought back with its history. */
function Remove({ id }: { id: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [isAsking, setIsAsking] = useState(false);
  const remove = useRemoveMedicine(id);
  if (!isAsking) {
    return (
      <Button variant="danger" label={t('medicines.stop')} onPress={() => setIsAsking(true)} />
    );
  }
  return (
    <>
      <Notice tone="info" text={t('medicines.stopNote')} />
      {remove.error ? <Notice tone="danger" text={errorText(t, remove.error)} /> : null}
      <Button
        variant="danger"
        label={t('medicines.stopConfirm')}
        onPress={() => remove.mutate(undefined, { onSuccess: () => router.back() })}
        busy={remove.isPending}
      />
      <Button
        variant="link"
        label={t('medicines.keep')}
        onPress={() => setIsAsking(false)}
        disabled={remove.isPending}
      />
    </>
  );
}
