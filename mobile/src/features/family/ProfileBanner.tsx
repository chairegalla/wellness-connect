import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { colors } from '@/lib/theme';
import { useSessionStore } from '@/store/session';

/** Names the family member whose data is shown. Nothing is shown for the patient's own data. */
export function ProfileBanner() {
  const { t } = useTranslation();
  const member = useSessionStore((state) => state.activeMember);
  const lostMember = useSessionStore((state) => state.lostMember);
  if (lostMember) {
    return (
      <View style={styles.lost}>
        <Notice tone="danger" text={t('family.lostAccess', { name: lostMember })} />
        <Button
          variant="link"
          label={t('common.ok')}
          onPress={() => useSessionStore.getState().setActiveMember(null)}
        />
      </View>
    );
  }
  if (!member) return null;
  return (
    <Text style={styles.banner} accessibilityLiveRegion="polite">
      {t('family.viewing', {
        name: member.fullName,
        relationship: t(`family.relationships.${member.relationship}`).toLowerCase(),
      })}
    </Text>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '600',
    color: colors.accent,
    backgroundColor: colors.accentBackground,
  },
  lost: { paddingHorizontal: 20, paddingTop: 12, backgroundColor: colors.background },
});
