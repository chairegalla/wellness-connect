import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Body, Screen } from '@/components/ui/Screen';
import { useBranches } from '@/features/auth/authApi';
import { shortBranchName } from '@/features/doctors/filters';
import { colors } from '@/lib/theme';

export default function BranchesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const branches = useBranches();
  return (
    <Screen>
      {branches.data ? (
        branches.data.map(({ branchId, name, address }) => (
          <Pressable
            key={branchId}
            accessibilityRole="button"
            accessibilityLabel={`${shortBranchName(name)}. ${address}`}
            accessibilityHint={t('branches.hint')}
            onPress={() => router.push({ pathname: '/branch', params: { id: branchId } })}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Text style={styles.name}>{shortBranchName(name)}</Text>
            <Body muted>{address}</Body>
          </Pressable>
        ))
      ) : (
        <QueryStatus query={branches} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: 2,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  pressed: { opacity: 0.7 },
  name: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text },
});
