import type { PharmacyOrder } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ListRow } from '@/components/ui/ListRow';
import { shortBranchName } from '@/features/doctors/filters';
import { formatDateTime } from '@/lib/dates';
import { formatRupees } from '@/lib/money';

/** Whether the order waits for the patient: to pay, to decide, or to answer about a substitute. */
export const needsPatient = ({ status, duePaise, items }: PharmacyOrder) =>
  status === 'on-hold' ||
  duePaise > 0 ||
  items.some(({ substitute }) => substitute?.status === 'proposed');

export function OrderRow({ order }: { order: PharmacyOrder }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { orderId, status, items, fulfilment, branch, totalPaise, createdAt } = order;
  const isWaiting = needsPatient(order);
  const isBad = isWaiting || status === 'cancelled';
  return (
    <ListRow
      title={items.map(({ name }) => name).join(', ')}
      details={[
        [t(`cart.${fulfilment}`), branch && shortBranchName(branch.name)]
          .filter(Boolean)
          .join(' · '),
        [formatDateTime(createdAt), status === 'cancelled' ? null : formatRupees(totalPaise)]
          .filter(Boolean)
          .join(' · '),
      ]}
      state={[t(`order.statuses.${status}`), isWaiting ? t('order.needsYou') : null]
        .filter(Boolean)
        .join(' · ')}
      tone={isBad ? 'danger' : 'ok'}
      onPress={() => router.push({ pathname: '/order', params: { id: orderId } })}
    />
  );
}
