import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { PlaceholderScreen } from '@/components/PlaceholderScreen';
import { Button } from '@/components/ui/Button';
import { signOut } from '@/features/auth/authApi';
import { colors } from '@/lib/theme';

export default function ProfileScreen() {
  const { t } = useTranslation();
  const leave = useMutation({ mutationFn: signOut });

  return (
    <View style={styles.container}>
      <PlaceholderScreen title={t('tabs.profile')} description={t('placeholder.profile')} />
      <Button
        variant="secondary"
        label={t('signOut.action')}
        onPress={() => leave.mutate()}
        busy={leave.isPending}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, backgroundColor: colors.background },
});
