import type { Branch } from '@wellness/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { useBranches } from '@/features/auth/authApi';
import { directionsUrl } from '@/features/doctors/directions';
import { shortBranchName } from '@/features/doctors/filters';
import { colors } from '@/lib/theme';

export default function BranchScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const branches = useBranches();
  const branch = branches.data?.find((item) => item.branchId === id);
  return (
    <Screen>
      {branch ? (
        <Details branch={branch} />
      ) : branches.data ? (
        <Body>{t('branches.notFound')}</Body>
      ) : (
        <QueryStatus query={branches} />
      )}
    </Screen>
  );
}

function Details({ branch }: { branch: Branch }) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<string>();
  const open = (url: string, message: string) => {
    setFailure(undefined);
    Linking.openURL(url).catch(() => setFailure(message));
  };
  return (
    <>
      <View>
        <Title>{shortBranchName(branch.name)}</Title>
        <Body>{branch.address}</Body>
        <Body muted>{branch.phone}</Body>
      </View>
      {failure ? <Notice tone="danger" text={failure} /> : null}
      <Button
        label={t('branches.directions')}
        hint={t('branches.directionsHint')}
        onPress={() => open(directionsUrl(branch), t('branches.noMaps'))}
      />
      <Button
        variant="secondary"
        label={t('branches.call')}
        hint={t('emergency.hint')}
        onPress={() => open(`tel:${branch.phone}`, t('branches.noDialer', { phone: branch.phone }))}
      />
      <Text style={styles.heading} accessibilityRole="header">
        {t('branches.departments')}
      </Text>
      <Body>{branch.departments.join('\n')}</Body>
    </>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 18, fontWeight: '700', color: colors.text },
});
