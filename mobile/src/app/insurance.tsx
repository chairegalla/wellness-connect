import type { ClaimSummary, InsurancePolicy } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { ListRow } from '@/components/ui/ListRow';
import { Body, Screen } from '@/components/ui/Screen';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { claimState, claimTitle, policyDates } from '@/features/insurance/describe';
import { useClaims, usePolicies } from '@/features/insurance/insuranceApi';
import { formatDayOf } from '@/lib/dates';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';
import { useSecureScreen } from '@/lib/useSecureScreen';

export default function InsuranceScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  useSecureScreen();
  return (
    <>
      <ProfileBanner />
      <Screen>
        <Policies />
        <Button label={t('insurance.add')} onPress={() => router.push('/edit-policy')} />
        <Claims />
      </Screen>
    </>
  );
}

function Policies() {
  const { t } = useTranslation();
  const policies = usePolicies();
  useRefetchOnFocus(policies.refetch);
  if (!policies.data) return <QueryStatus query={policies} />;
  if (!policies.data.length) return <Body muted>{t('insurance.noPolicies')}</Body>;
  return (
    <View>
      {policies.data.map((policy) => (
        <PolicyRow key={policy.id} policy={policy} />
      ))}
    </View>
  );
}

const TONES = { verified: 'ok', pending: 'muted', rejected: 'danger', expired: 'danger' } as const;

function PolicyRow({ policy }: { policy: InsurancePolicy }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { id, insurer, policyNumberEnding, status } = policy;
  return (
    <ListRow
      title={insurer?.name ?? t('insurance.unknownInsurer')}
      details={[t('insurance.numberEnds', { ending: policyNumberEnding }), policyDates(policy)]}
      state={t(`insurance.statuses.${status}`)}
      tone={TONES[status]}
      onPress={() => router.push({ pathname: '/policy', params: { id } })}
    />
  );
}

function Claims() {
  const { t } = useTranslation();
  const claims = useClaims();
  useRefetchOnFocus(claims.refetch);
  return (
    <View>
      <Heading>{t('insurance.claims')}</Heading>
      {!claims.data ? (
        <QueryStatus query={claims} />
      ) : claims.data.length ? (
        claims.data.map((claim) => <ClaimRow key={claim.claimId} claim={claim} />)
      ) : (
        <Body muted>{t('insurance.noClaims')}</Body>
      )}
    </View>
  );
}

function ClaimRow({ claim }: { claim: ClaimSummary }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { claimId, type, insurer, branch, submittedAt } = claim;
  const { text, tone } = claimState(t, claim);
  return (
    <ListRow
      title={claimTitle(t, claim)}
      details={[
        t(`claim.types.${type}`),
        [branch?.name, formatDayOf(submittedAt)].filter(Boolean).join(' · '),
        insurer?.name,
      ]}
      state={text}
      tone={tone}
      onPress={() => router.push({ pathname: '/claim', params: { id: claimId } })}
    />
  );
}
