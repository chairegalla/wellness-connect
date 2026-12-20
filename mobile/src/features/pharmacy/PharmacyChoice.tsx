import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Heading } from '@/components/ui/DetailRow';
import { shortBranchName } from '@/features/doctors/filters';
import { useCart, usePharmacies } from './pharmacyApi';

/** The pharmacy that the order goes to. Prices and stock belong to it. */
export function PharmacyChoice() {
  const { t } = useTranslation();
  const { query, chosen } = usePharmacies();
  const { change } = useCart();
  const [isOpen, setIsOpen] = useState(false);
  if (!chosen) return null;
  const shown = isOpen ? (query.data ?? []) : [chosen];
  return (
    <View accessibilityRole="radiogroup">
      <Heading>{t('pharmacy.from')}</Heading>
      {shown.map(({ branchId, name, city, delivery }) => (
        <Choice
          key={branchId}
          kind="radio"
          label={shortBranchName(name)}
          description={[city, delivery ? null : t('pharmacy.noDelivery')]
            .filter(Boolean)
            .join(' · ')}
          checked={branchId === chosen.branchId}
          onPress={() => {
            change(() => ({ branchId }));
            setIsOpen(false);
          }}
        />
      ))}
      {isOpen || (query.data?.length ?? 0) < 2 ? null : (
        <Button
          variant="link"
          label={t('pharmacy.otherPharmacy')}
          onPress={() => setIsOpen(true)}
        />
      )}
    </View>
  );
}
