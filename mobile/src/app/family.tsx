import type { Family, FamilyMember } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { describeMember } from '@/features/family/describe';
import { useFamily, useRemoveMember } from '@/features/family/familyApi';
import { formatDayOf } from '@/lib/dates';
import { colors } from '@/lib/theme';

export default function FamilyScreen() {
  const family = useFamily();
  return (
    <Screen>
      {family.data ? <Members family={family.data} /> : <QueryStatus query={family} />}
    </Screen>
  );
}

function Members({ family: { members, limit } }: { family: Family }) {
  const { t } = useTranslation();
  const router = useRouter();
  const isFull = members.length >= limit;
  return (
    <>
      <Body>{t('family.intro')}</Body>
      {members.map((member) => (
        <Member key={member.id} member={member} />
      ))}
      <Body muted>{t('family.members', { count: members.length, limit })}</Body>
      {isFull ? <Notice tone="info" text={t('family.full', { limit })} /> : null}
      <Button
        label={t('family.add')}
        onPress={() => router.push('/add-family-member')}
        disabled={isFull}
      />
    </>
  );
}

function Member({ member }: { member: FamilyMember }) {
  const { t } = useTranslation();
  const [isAsking, setIsAsking] = useState(false);
  const remove = useRemoveMember();
  const name = member.fullName;
  return (
    <View style={styles.member}>
      <View accessible>
        <Text style={styles.name}>{name}</Text>
        <Body muted>{describeMember(t, member)}</Body>
        <Body muted>{t('profile.hospitalId', { id: member.hisPatientId })}</Body>
        {member.isShared ? <Text style={styles.shared}>{t('family.shared')}</Text> : null}
      </View>
      {member.adultConsent ? <AdultConsent member={member} /> : null}
      {isAsking ? (
        <>
          <Notice tone="danger" text={t('family.removeWarning', { name })} />
          {remove.error ? <Notice tone="danger" text={errorText(t, remove.error)} /> : null}
          <Button
            variant="danger"
            label={t('family.removeConfirm', { name })}
            onPress={() => remove.mutate(member.id)}
            busy={remove.isPending}
          />
          <Button label={t('family.keep', { name })} onPress={() => setIsAsking(false)} />
        </>
      ) : (
        <Button
          variant="secondary"
          label={t('family.remove', { name })}
          onPress={() => setIsAsking(true)}
        />
      )}
    </View>
  );
}

/** Leads to asking a member who turned 18 for their own consent. */
function AdultConsent({ member }: { member: FamilyMember }) {
  const { t } = useTranslation();
  const router = useRouter();
  const name = member.fullName;
  const dueAt = member.adultConsent?.dueAt;
  return (
    <>
      <Notice
        tone={dueAt ? 'danger' : 'info'}
        text={
          dueAt
            ? t('family.needsConsent', { name, date: formatDayOf(dueAt) })
            : t('family.needsNumber', { name })
        }
      />
      <Button
        label={t('family.askConsent', { name })}
        onPress={() => router.push({ pathname: '/adult-consent', params: { id: member.id } })}
      />
    </>
  );
}

const styles = StyleSheet.create({
  member: {
    gap: 8,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  name: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text },
  shared: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: colors.accent },
});
