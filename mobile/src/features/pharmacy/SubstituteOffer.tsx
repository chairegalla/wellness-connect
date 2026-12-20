import type { PharmacyOrderItem } from '@wellness/contracts';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { DetailRow, Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { formatDateTime } from '@/lib/dates';
import { formatRupees } from '@/lib/money';
import { useChangeOrder } from './pharmacyApi';

type Props = { orderId: string; item: PharmacyOrderItem };

/** Another brand of the same medicine, because this one is out of stock. Only the patient decides. */
export function SubstituteOffer({ orderId, item }: Props) {
  const { t } = useTranslation();
  const { mutate, isPending, error, variables } = useChangeOrder(orderId);
  const { substitute } = item;
  if (!substitute) return null;
  const { substitutionId, name, packSize, unitPricePaise, differencePaise, answerBy } = substitute;
  const amount = formatRupees(Math.abs(differencePaise));
  const price = t('pharmacy.perPack', { price: formatRupees(unitPricePaise) });
  const isApproving =
    isPending && variables !== undefined && 'approve' in variables && variables.approve;
  const answer = (approve: boolean) => mutate({ substitutionId, approve });
  return (
    <View style={{ gap: 8 }}>
      <Heading>{t('order.substitute.title')}</Heading>
      <Notice tone="danger" text={t('order.substitute.outOfStock', { name: item.name })} />
      <DetailRow label={t('order.substitute.offer')} value={name} />
      <Body muted>{`${packSize} · ${price}`}</Body>
      <Body>{t('order.substitute.same')}</Body>
      <Body>
        {differencePaise === 0
          ? t('order.substitute.samePrice')
          : t(differencePaise > 0 ? 'order.substitute.dearer' : 'order.substitute.cheaper', {
              amount,
            })}
      </Body>
      {error ? <Notice tone="danger" text={errorText(t, error)} /> : null}
      <Button
        label={t('order.substitute.approve')}
        onPress={() => answer(true)}
        busy={isApproving}
        disabled={isPending && !isApproving}
      />
      <Button
        variant="secondary"
        label={t('order.substitute.decline')}
        onPress={() => answer(false)}
        busy={isPending && !isApproving}
        disabled={isApproving}
      />
      <Body muted>{t('order.substitute.answerBy', { time: formatDateTime(answerBy) })}</Body>
    </View>
  );
}
