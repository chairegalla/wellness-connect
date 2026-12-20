import type { ApiErrorBody } from '@wellness/contracts';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';

type Props = {
  matches: NonNullable<ApiErrorBody['matches']>;
  onConfirm: () => void;
  onCancel: () => void;
  isPending: boolean;
};

/** Nothing has been saved yet: the patient has to decide. */
export function AllergyWarning({ matches, onConfirm, onCancel, isPending }: Props) {
  const { t } = useTranslation();
  return (
    <>
      {matches.map(({ name, allergies }) => (
        <Notice
          key={name}
          tone="danger"
          text={t('medicines.allergy', { name, allergies: allergies.join(', ') })}
        />
      ))}
      <Notice tone="info" text={t('medicines.allergyAdvice')} />
      <Button label={t('medicines.doNotAdd')} onPress={onCancel} disabled={isPending} />
      <Button
        variant="danger"
        label={t('medicines.addAnyway')}
        onPress={onConfirm}
        busy={isPending}
      />
    </>
  );
}
