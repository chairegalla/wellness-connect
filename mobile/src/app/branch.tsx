import type { Branch } from '@wellness/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { CallBranchButton } from '@/components/CallBranchButton';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { useBranches } from '@/features/auth/authApi';
import { directionsUrl } from '@/features/doctors/directions';
import { shortBranchName } from '@/features/doctors/filters';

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
  const [hasFailed, setHasFailed] = useState(false);
  return (
    <>
      <View>
        <Title>{shortBranchName(branch.name)}</Title>
        <Body>{branch.address}</Body>
        <Body muted>{branch.phone}</Body>
      </View>
      <Button
        label={t('branches.directions')}
        hint={t('branches.directionsHint')}
        onPress={() => {
          setHasFailed(false);
          Linking.openURL(directionsUrl(branch)).catch(() => setHasFailed(true));
        }}
      />
      {hasFailed ? <Notice tone="danger" text={t('branches.noMaps')} /> : null}
      <CallBranchButton phone={branch.phone} />
      <Heading>{t('branches.departments')}</Heading>
      <Body>{branch.departments.join('\n')}</Body>
    </>
  );
}
