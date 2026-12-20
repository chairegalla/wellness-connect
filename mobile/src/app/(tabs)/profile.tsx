import type { Profile } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { useFeature } from '@/features/app-config/appConfigStore';
import { signOut } from '@/features/auth/authApi';
import { maskMobile } from '@/features/auth/validation';
import { useActiveProfile } from '@/features/profile/profileApi';
import { appLanguages } from '@/i18n/language';
import { formatDate } from '@/lib/dates';
import { colors } from '@/lib/theme';
import { useSessionStore } from '@/store/session';

export default function ProfileScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const profile = useActiveProfile();
  const hasPayments = useFeature('payments');
  const hasInsurance = useFeature('insurance');
  const leave = useMutation({ mutationFn: () => signOut() });

  return (
    <Screen
      footer={
        <>
          <Button
            variant="secondary"
            label={t('signOut.action')}
            onPress={() => leave.mutate()}
            busy={leave.isPending}
            worksOffline
          />
          <Button
            variant="link"
            label={t('profile.deleteAccount')}
            onPress={() => router.push('/delete-account')}
          />
        </>
      }
    >
      {profile.data ? <Details profile={profile.data} /> : <QueryStatus query={profile} />}
      {hasPayments ? (
        <Button
          variant="secondary"
          label={t('bills.title')}
          onPress={() => router.push('/bills')}
        />
      ) : null}
      {hasInsurance ? (
        <Button
          variant="secondary"
          label={t('insurance.title')}
          onPress={() => router.push('/insurance')}
        />
      ) : null}
      <AccountLinks />
    </Screen>
  );
}

function Details({ profile }: { profile: Profile }) {
  const { t } = useTranslation();
  const router = useRouter();
  const isOwn = useSessionStore((state) => state.session?.profileId === profile.id);
  const { emergencyContact: contact } = profile;
  return (
    <>
      <View>
        <Title>{profile.fullName}</Title>
        <Body muted>{t('profile.hospitalId', { id: profile.hisPatientId })}</Body>
        <Body
          muted
        >{`${formatDate(profile.dateOfBirth)} · ${t(`details.${profile.gender}`)}`}</Body>
      </View>
      <View>
        <Row label={t('profile.mobile')} value={profile.mobile && maskMobile(profile.mobile)} />
        <Row label={t('profile.email')} value={profile.email} />
        <Row label={t('profile.address')} value={profile.address} />
        <Row label={t('profile.bloodGroup')} value={profile.bloodGroup} />
        <Row label={t('profile.allergies')} value={profile.allergies.join(', ')} />
        <Row
          label={t('profile.emergencyContact')}
          value={contact && t('profile.contact', contact)}
        />
      </View>
      <Body muted>{t(isOwn ? 'profile.fromHospital' : 'profile.memberFromHospital')}</Body>
      <Button
        label={t(isOwn ? 'profile.edit' : 'profile.editMember')}
        onPress={() => router.push('/edit-profile')}
      />
    </>
  );
}

/** These are about the patient's own account, whichever profile is active. */
function AccountLinks() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <>
      <Text style={styles.heading} accessibilityRole="header">
        {t('profile.account')}
      </Text>
      <Button
        variant="secondary"
        label={t('profile.family')}
        onPress={() => router.push('/family')}
      />
      <Button
        variant="secondary"
        label={t('profile.changeMobile')}
        onPress={() => router.push('/change-mobile')}
      />
      <Button
        variant="secondary"
        label={t('devices.title')}
        onPress={() => router.push('/devices')}
      />
      <Button
        variant="secondary"
        label={t('inbox.settings')}
        onPress={() => router.push('/notification-settings')}
      />
      <Button
        variant="secondary"
        label={t('profile.privacy')}
        onPress={() => router.push('/privacy')}
      />
      {appLanguages().length > 1 ? (
        <Button
          variant="secondary"
          label={t('language.title')}
          onPress={() => router.push('/language')}
          worksOffline
        />
      ) : null}
      <Button variant="secondary" label={t('help.title')} onPress={() => router.push('/help')} />
    </>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  const { t } = useTranslation();
  return (
    <View style={styles.row} accessible>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, !value && styles.empty]}>{value || t('profile.notAdded')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 18, fontWeight: '700', color: colors.text },
  row: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  label: { fontSize: 14, color: colors.muted },
  value: { fontSize: 16, lineHeight: 22, color: colors.text },
  empty: { color: colors.muted },
});
