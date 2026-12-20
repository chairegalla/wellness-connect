import type { Medicine } from '@wellness/contracts';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatRupees } from '@/lib/money';
import { colors, TOUCH_SIZE } from '@/lib/theme';
import { MAX_PACKS } from './cartStore';

type Props = {
  medicine: Medicine;
  quantity: number;
  /** Packs can always be taken away. */
  canAdd: boolean;
  onChange: (quantity: number) => void;
};

/** A medicine with its price for one pack, and how many packs are in the cart. */
export function MedicineRow({ medicine, quantity, canAdd, onChange }: Props) {
  const { t } = useTranslation();
  const { genericName, strength, form, packSize, pricePaise, inStock, availability } = medicine;
  const name = `${medicine.name} ${medicine.name.includes(strength) ? '' : strength}`.trim();
  const notes = [
    availability === 'counter-only'
      ? t('pharmacy.counterOnly')
      : inStock
        ? null
        : t('pharmacy.outOfStock'),
    medicine.prescriptionRequired ? t('pharmacy.needsPrescription') : null,
    availability === 'pickup-only' ? t('pharmacy.pickupOnly') : null,
  ].filter((note): note is string => note !== null);
  return (
    <View style={styles.row}>
      <View style={styles.texts} accessible>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.detail}>{[genericName, form, packSize].join(' · ')}</Text>
        <Text style={styles.price}>
          {t('pharmacy.perPack', { price: formatRupees(pricePaise) })}
        </Text>
        {notes.map((note) => (
          <Text key={note} style={styles.note}>
            {note}
          </Text>
        ))}
      </View>
      <View style={styles.packs}>
        {quantity ? (
          <>
            <Step
              sign="−"
              label={t('pharmacy.less', { name })}
              onPress={() => onChange(quantity - 1)}
            />
            <Text
              style={styles.count}
              accessibilityLabel={t('pharmacy.packs', { count: quantity })}
            >
              {quantity}
            </Text>
          </>
        ) : null}
        {quantity && canAdd && quantity < MAX_PACKS ? (
          <Step
            sign="+"
            label={t('pharmacy.more', { name })}
            onPress={() => onChange(quantity + 1)}
          />
        ) : null}
        {!quantity && canAdd ? (
          <Step
            sign={t('pharmacy.add')}
            label={t('pharmacy.addNamed', { name })}
            onPress={() => onChange(1)}
          />
        ) : null}
      </View>
    </View>
  );
}

function Step({ sign, label, onPress }: { sign: string; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.step, pressed && styles.pressed]}
    >
      <Text style={styles.sign}>{sign}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  texts: { flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: 2 },
  name: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text },
  detail: { fontSize: 14, lineHeight: 20, color: colors.muted },
  price: { fontSize: 15, lineHeight: 22, color: colors.text },
  note: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.danger },
  packs: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  count: { minWidth: 28, textAlign: 'center', fontSize: 16, fontWeight: '600', color: colors.text },
  step: {
    minWidth: TOUCH_SIZE,
    minHeight: TOUCH_SIZE,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: 10,
  },
  pressed: { opacity: 0.7 },
  sign: { fontSize: 16, fontWeight: '600', color: colors.accent },
});
