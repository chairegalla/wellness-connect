import Ionicons from '@expo/vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { colors } from '@/lib/theme';
import { useSessionStore } from '@/store/session';

/** Shown once, after registering links a hospital record the patient already had. */
export default function RecordFoundScreen() {
  const { t } = useTranslation();
  const dismiss = useSessionStore((state) => state.dismissFoundRecord);
  const record = useSessionStore((state) => state.foundRecord);
  if (!record) return null;

  return (
    <Screen padTop footer={<Button label={t('common.continue')} onPress={dismiss} />}>
      <Ionicons name="checkmark-circle" size={56} color={colors.ok} />
      <Title>{t('recordFound.title')}</Title>
      <View style={styles.card}>
        <Text style={styles.name}>{record.fullName}</Text>
        <Body>{t('recordFound.hospitalId', { id: record.hisPatientId })}</Body>
      </View>
      <Body muted>{t('recordFound.body')}</Body>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: 10, padding: 16, gap: 4 },
  name: { fontSize: 18, fontWeight: '600', color: colors.text },
});
