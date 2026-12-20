import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { FileField } from '@/components/FileField';
import { QueryStatus } from '@/components/QueryStatus';
import { Choice } from '@/components/ui/Choice';
import { Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body } from '@/components/ui/Screen';
import { Button } from '@/components/ui/Button';
import { errorText } from '@/features/auth/errorText';
import { usePrescriptions } from '@/features/records/recordsApi';
import { formatDayOf } from '@/lib/dates';
import type { PickedFile } from '@/lib/pickFile';
import { MAX_PRESCRIPTIONS } from './cartStore';
import { useCart, useUploadPrescription } from './pharmacyApi';

const NEWEST_SHOWN = 5;

/** The prescriptions that the pharmacist checks: of the hospital, or a photo or PDF of another. */
export function PrescriptionPicker() {
  const { t } = useTranslation();
  const { cart, change } = useCart();
  const prescriptions = usePrescriptions();
  const { prescriptionIds, uploadIds } = cart;
  const shown = prescriptions.data?.filter(
    ({ prescriptionId }, index) => index < NEWEST_SHOWN || prescriptionIds.includes(prescriptionId),
  );
  const toggle = (id: string) =>
    change(({ prescriptionIds: chosen }) => ({
      prescriptionIds: chosen.includes(id)
        ? chosen.filter((entry) => entry !== id)
        : [...chosen, id].slice(-MAX_PRESCRIPTIONS),
    }));
  return (
    <>
      <View>
        <Heading>{t('cart.prescription')}</Heading>
        <Body>{t('cart.prescriptionIntro')}</Body>
        {shown ? (
          shown.map(({ prescriptionId, doctor, issuedAt, medicineNames }) => (
            <Choice
              key={prescriptionId}
              kind="checkbox"
              label={[doctor?.name ?? t('records.prescription'), formatDayOf(issuedAt)].join(' · ')}
              description={medicineNames.join(', ')}
              checked={prescriptionIds.includes(prescriptionId)}
              onPress={() => toggle(prescriptionId)}
            />
          ))
        ) : (
          <QueryStatus query={prescriptions} />
        )}
      </View>
      {uploadIds.map((id, index) => (
        <View key={id}>
          <Body>{t('cart.uploaded', { number: index + 1 })}</Body>
          <Button
            variant="link"
            label={t('cart.removeUpload', { number: index + 1 })}
            onPress={() =>
              change((current) => ({
                uploadIds: current.uploadIds.filter((entry) => entry !== id),
              }))
            }
          />
        </View>
      ))}
      {uploadIds.length < MAX_PRESCRIPTIONS ? <Upload key={uploadIds.length} /> : null}
    </>
  );
}

function Upload() {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<{ id: string; file: PickedFile } | null>(null);
  const upload = useUploadPrescription();
  return (
    <>
      <FileField
        label={t('cart.photo')}
        value={picked?.file ?? null}
        onChange={(file) => {
          const next = { id: Crypto.randomUUID(), file };
          setPicked(next);
          upload.mutate(next);
        }}
      />
      {upload.isPending ? <Body muted>{t('cart.sending')}</Body> : null}
      {upload.error ? (
        <>
          <Notice tone="danger" text={errorText(t, upload.error)} />
          <Button
            variant="secondary"
            label={t('common.tryAgain')}
            onPress={() => picked && upload.mutate(picked)}
            busy={upload.isPending}
          />
        </>
      ) : null}
    </>
  );
}
