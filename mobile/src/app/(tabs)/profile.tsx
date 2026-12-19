import type { Profile } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Body, Screen, Title } from '@/components/ui/Screen';
import { signOut } from '@/features/auth/authApi';
import { maskMobile } from '@/features/auth/validation';
import { useOwnProfile } from '@/features/profile/profileApi';
import { formatDate } from '@/lib/dates';
import { colors } from '@/lib/theme';

export default function ProfileScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const profile = useOwnProfile();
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
    </Screen>
  );
}

function Details({ profile }: { profile: Profile }) {
  const { t } = useTranslation();
  const router = useRouter();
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
      <Button label={t('profile.edit')} onPress={() => router.push('/edit-profile')} />
      <Button
        variant="secondary"
        label={t('profile.changeMobile')}
        onPress={() => router.push('/change-mobile')}
      />
      <Button
        variant="secondary"
        label={t('profile.privacy')}
        onPress={() => router.push('/privacy')}
      />
      <Body muted>{t('profile.fromHospital')}</Body>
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
  row: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  label: { fontSize: 14, color: colors.muted },
  value: { fontSize: 16, lineHeight: 22, color: colors.text },
  empty: { color: colors.muted },
});
