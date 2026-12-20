import Ionicons from '@expo/vector-icons/Ionicons';
import type { PharmacyOrder } from '@wellness/contracts';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { Heading } from '@/components/ui/DetailRow';
import { colors } from '@/lib/theme';

const stepsOf = (fulfilment: PharmacyOrder['fulfilment']) =>
  [
    'placed',
    'verified',
    'packed',
    fulfilment === 'pickup' ? 'ready-for-pickup' : 'out-for-delivery',
    'delivered',
  ] as const;

/** The way of an order from paid to handed over. Nothing while it is not under way. */
export function OrderProgress({ order }: { order: PharmacyOrder }) {
  const { t } = useTranslation();
  const steps = stepsOf(order.fulfilment);
  const reached = steps.findIndex((step) => step === order.status);
  if (reached < 0) return null;
  return (
    <View>
      <Heading>{t('order.progress')}</Heading>
      {steps.map((step, index) => {
        const isDone = index <= reached;
        const name = t(`order.statuses.${step}`);
        return (
          <View
            key={step}
            style={styles.step}
            accessible
            accessibilityLabel={t(isDone ? 'order.stepDone' : 'order.stepOpen', { name })}
          >
            <Ionicons
              name={isDone ? 'checkmark-circle' : 'ellipse-outline'}
              size={22}
              color={isDone ? colors.ok : colors.muted}
            />
            <Text style={[styles.text, index === reached && styles.current]}>{name}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  text: { flex: 1, fontSize: 16, lineHeight: 22, color: colors.text },
  current: { fontWeight: '700' },
});
