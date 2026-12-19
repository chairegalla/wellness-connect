import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Notice } from '@/components/ui/Notice';
import { Body } from '@/components/ui/Screen';
import { colors } from '@/lib/theme';
import { useBranches } from './authApi';

type Props = {
  label: string;
  help: string;
  value: string | undefined;
  onChange: (id: string | undefined) => void;
};

/** An optional choice of a branch, for someone the hospital does not know yet. */
export function BranchList({ label, help, value, onChange }: Props) {
  const { t } = useTranslation();
  const branches = useBranches();
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <Body muted>{help}</Body>
      {branches.isPending ? <Body muted>{t('details.branchesLoading')}</Body> : null}
      {branches.isError ? (
        <View style={styles.failed}>
          <Notice tone="info" text={t('details.branchesFailed')} />
          <Button
            variant="link"
            label={t('common.tryAgain')}
            onPress={() => void branches.refetch()}
            busy={branches.isFetching}
          />
        </View>
      ) : null}
      {branches.data?.map(({ branchId, name, city }) => (
        <Choice
          key={branchId}
          kind="radio"
          label={name}
          description={city}
          checked={branchId === value}
          // Tapping the chosen branch again goes back to not choosing one.
          onPress={() => onChange(branchId === value ? undefined : branchId)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  failed: { marginTop: 8 },
});
