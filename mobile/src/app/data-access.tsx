import type { AccountAccess } from '@wellness/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import { useAccountAccess, useRevokeAccess } from '@/features/family/familyApi';
import { formatDayOf } from '@/lib/dates';
import { colors } from '@/lib/theme';

/** Always about the patient's own records, whichever profile is active. */
export default function DataAccessScreen() {
  const { t } = useTranslation();
  const access = useAccountAccess();
  if (!access.data) {
    return (
      <Screen>
        <QueryStatus query={access} />
      </Screen>
    );
  }
  if (access.data.length === 0) {
    return (
      <Screen>
        <Body>{t('dataAccess.nobody')}</Body>
      </Screen>
    );
  }
  return (
    <Screen>
      <Body>{t('dataAccess.intro')}</Body>
      {access.data.map((item) => (
        <Account key={item.id} access={item} />
      ))}
      <Body muted>{t('dataAccess.note')}</Body>
    </Screen>
  );
}

function Account({ access }: { access: AccountAccess }) {
  const { t } = useTranslation();
  const [isAsking, setIsAsking] = useState(false);
  const revoke = useRevokeAccess();
  const name = access.holderName;
  return (
    <View style={styles.account}>
      <View accessible>
        <Text style={styles.name}>{name}</Text>
        <Body muted>
          {t('dataAccess.description', {
            relationship: t(`family.relationships.${access.relationship}`).toLowerCase(),
            date: formatDayOf(access.since),
          })}
        </Body>
      </View>
      {isAsking ? (
        <>
          <Notice tone="danger" text={t('dataAccess.warning', { name })} />
          {revoke.error ? <Notice tone="danger" text={errorText(t, revoke.error)} /> : null}
          <Button
            variant="danger"
            label={t('dataAccess.confirm')}
            onPress={() => revoke.mutate(access.id)}
            busy={revoke.isPending}
          />
          <Button label={t('dataAccess.keep')} onPress={() => setIsAsking(false)} />
        </>
      ) : (
        <Button
          variant="secondary"
          label={t('dataAccess.revoke', { name })}
          onPress={() => setIsAsking(true)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  account: {
    gap: 8,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  name: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text },
});
