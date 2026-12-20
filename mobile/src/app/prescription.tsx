import type { Prescription } from '@wellness/contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { DocumentButtons } from '@/components/DocumentButtons';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { DetailRow, Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { useFeature } from '@/features/app-config/appConfigStore';
import { errorText } from '@/features/auth/errorText';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { AllergyWarning } from '@/features/medicines/AllergyWarning';
import { useAddFromPrescription } from '@/features/medicines/medicinesApi';
import { useOrderPrescription } from '@/features/pharmacy/pharmacyApi';
import { placeAndDay } from '@/features/records/describe';
import { prescriptionFile, usePrescription } from '@/features/records/recordsApi';
import { ApiError } from '@/lib/api';
import { useSecureScreen } from '@/lib/useSecureScreen';
import { useSessionStore } from '@/store/session';

export default function PrescriptionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const prescription = usePrescription(id);
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>
        {prescription.data ? (
          <Details prescription={prescription.data} />
        ) : (
          <QueryStatus query={prescription} />
        )}
      </Screen>
    </>
  );
}

function Details({ prescription }: { prescription: Prescription }) {
  const { t } = useTranslation();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  const hasPharmacy = useFeature('pharmacy');
  const hasMedicines = useFeature('medications');
  const { prescriptionId, issuedAt, doctor, items, canOrder } = prescription;
  return (
    <>
      <View>
        <Title>{doctor?.name ?? t('records.prescription')}</Title>
        <Body muted>{placeAndDay(prescription, issuedAt)}</Body>
      </View>
      <View>
        <Heading>{t('records.medicines')}</Heading>
        {items.map(({ itemId, medicineName, dose, frequency, durationDays, instructions }) => (
          <DetailRow
            key={itemId}
            label={[
              dose,
              frequency,
              durationDays === null ? null : t('records.days', { count: durationDays }),
              instructions,
            ]
              .filter(Boolean)
              .join(' · ')}
            value={medicineName}
          />
        ))}
      </View>
      {canOrder && hasPharmacy ? <OrderFromPharmacy prescriptionId={prescriptionId} /> : null}
      {hasMedicines ? <AddToMedicines prescriptionId={prescriptionId} /> : null}
      <DocumentButtons
        document={{
          path: prescriptionFile(prescriptionId),
          profileId,
          fileName: 'prescription.pdf',
        }}
      />
    </>
  );
}

/** Puts all of its medicines in the cart, where the patient checks the packs. */
function OrderFromPharmacy({ prescriptionId }: { prescriptionId: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { mutate, error, isPending } = useOrderPrescription(prescriptionId);
  return (
    <>
      {error ? <Notice tone="danger" text={errorText(t, error)} /> : null}
      <Button
        label={t('records.order')}
        onPress={() => mutate(undefined, { onSuccess: () => router.push('/cart') })}
        busy={isPending}
      />
    </>
  );
}

function AddToMedicines({ prescriptionId }: { prescriptionId: string }) {
  const { t } = useTranslation();
  const { mutate, reset, data, error, isPending, variables } =
    useAddFromPrescription(prescriptionId);
  const matches =
    error instanceof ApiError && error.code === 'ALLERGY_MATCH' && error.body?.matches;
  if (matches || (isPending && variables)) {
    return (
      <AllergyWarning
        matches={matches || []}
        onConfirm={() => mutate(true)}
        onCancel={reset}
        isPending={isPending}
      />
    );
  }
  if (data) {
    const names = data.medications.map(({ name }) => name).join(', ');
    return (
      <>
        <Notice tone="info" text={t('medicines.added', { names })} />
        {data.ended.length ? (
          <Body muted>{t('medicines.ended', { names: data.ended.join(', ') })}</Body>
        ) : null}
      </>
    );
  }
  return (
    <>
      {error ? <Notice tone="danger" text={errorText(t, error)} /> : null}
      <Button
        variant="secondary"
        label={t('medicines.addFromPrescription')}
        onPress={() => mutate(false)}
        busy={isPending}
      />
    </>
  );
}
