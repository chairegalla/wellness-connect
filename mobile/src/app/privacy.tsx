import type { ConsentItem } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import {
  useConsents,
  useSetPromotions,
  useWithdrawFamilyConsent,
} from '@/features/privacy/privacyApi';
import { formatDayOf } from '@/lib/dates';
import { colors } from '@/lib/theme';

const REQUIRED = ['TERMS_OF_USE', 'PRIVACY_POLICY'];
const FAMILY = ['GUARDIAN', 'FAMILY_LINK'];
const NAMED = [...REQUIRED, ...FAMILY, 'PROMOTIONS', 'TELEMEDICINE'];

export default function PrivacyScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const consents = useConsents();
  return (
    <Screen>
      {consents.data ? <Consents consents={consents.data} /> : <QueryStatus query={consents} />}
      <Heading text={t('privacy.yourData')} />
      <Button
        variant="secondary"
        label={t('dataAccess.title')}
        onPress={() => router.push('/data-access')}
      />
      <Button
        variant="secondary"
        label={t('privacy.download')}
        onPress={() => router.push('/download-data')}
      />
      <Button
        variant="link"
        label={t('profile.deleteAccount')}
        onPress={() => router.push('/delete-account')}
      />
    </Screen>
  );
}

function Consents({ consents }: { consents: ConsentItem[] }) {
  const { t } = useTranslation();
  const isCurrent = ({ withdrawnAt }: ConsentItem) => withdrawnAt === null;
  const required = consents.filter((item) => isCurrent(item) && REQUIRED.includes(item.type));
  const promotions = consents.find((item) => isCurrent(item) && item.type === 'PROMOTIONS');
  const others = consents.filter((item) => item !== promotions && !required.includes(item));
  return (
    <>
      <Heading text={t('privacy.required')} />
      {required.map((consent) => (
        <RequiredConsent key={consent.id} consent={consent} />
      ))}
      <Heading text={t('privacy.optional')} />
      <Promotions consent={promotions} />
      {others.length > 0 ? <Heading text={t('privacy.others')} /> : null}
      {others.map((consent) =>
        isCurrent(consent) && FAMILY.includes(consent.type) ? (
          <FamilyConsent key={consent.id} consent={consent} />
        ) : (
          <Details key={consent.id} consent={consent} />
        ),
      )}
    </>
  );
}

/** The app does not work without these, so withdrawing one leads to deleting the account. */
function RequiredConsent({ consent }: { consent: ConsentItem }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [isAsking, setIsAsking] = useState(false);
  const name = t(`privacy.types.${consent.type}`);
  return (
    <View style={styles.consent}>
      <Details consent={consent} />
      {isAsking ? (
        <>
          <Notice tone="danger" text={t('privacy.withdrawRequired')} />
          <Button
            variant="danger"
            label={t('privacy.continueToDelete')}
            onPress={() => {
              setIsAsking(false);
              router.push('/delete-account');
            }}
          />
          <Button label={t('privacy.keep')} onPress={() => setIsAsking(false)} />
        </>
      ) : (
        <Button
          variant="secondary"
          label={t('privacy.withdraw', { name })}
          onPress={() => setIsAsking(true)}
        />
      )}
    </View>
  );
}

/** Withdrawing this ends the access to the family member. */
function FamilyConsent({ consent }: { consent: ConsentItem }) {
  const { t } = useTranslation();
  const [isAsking, setIsAsking] = useState(false);
  const withdraw = useWithdrawFamilyConsent(consent.id);
  const person = consent.personName ?? t('privacy.thisPerson');
  return (
    <View style={styles.consent}>
      <Details consent={consent} />
      {withdraw.error ? <Notice tone="danger" text={errorText(t, withdraw.error)} /> : null}
      {isAsking ? (
        <>
          <Notice tone="danger" text={t('privacy.withdrawFamily', { person })} />
          <Button
            variant="danger"
            label={t('privacy.removePerson', { person })}
            onPress={() => withdraw.mutate()}
            busy={withdraw.isPending}
          />
          <Button label={t('privacy.keep')} onPress={() => setIsAsking(false)} />
        </>
      ) : (
        <Button
          variant="secondary"
          label={t('privacy.withdrawFor', { person })}
          onPress={() => setIsAsking(true)}
        />
      )}
    </View>
  );
}

function Promotions({ consent }: { consent?: ConsentItem }) {
  const { t } = useTranslation();
  const change = useSetPromotions();
  const isAccepted = consent !== undefined;
  return (
    <>
      <Choice
        kind="checkbox"
        label={t('privacy.types.PROMOTIONS')}
        description={consent ? describe(t, consent) : t('privacy.notAccepted')}
        checked={change.isPending ? change.variables : isAccepted}
        onPress={() => {
          if (!change.isPending) change.mutate(!isAccepted);
        }}
      />
      {change.error ? <Notice tone="danger" text={errorText(t, change.error)} /> : null}
    </>
  );
}

function Details({ consent }: { consent: ConsentItem }) {
  const { t } = useTranslation();
  const name = NAMED.includes(consent.type)
    ? t(`privacy.types.${consent.type}`)
    : t('privacy.types.other');
  return (
    <View accessible>
      <Text style={styles.name}>
        {consent.personName ? t('privacy.about', { name, person: consent.personName }) : name}
      </Text>
      <Body muted>{describe(t, consent)}</Body>
    </View>
  );
}

type Translate = ReturnType<typeof useTranslation>['t'];

function describe(t: Translate, { textVersion, grantedAt, withdrawnAt }: ConsentItem): string {
  const values = { version: textVersion, date: formatDayOf(grantedAt) };
  return withdrawnAt
    ? t('privacy.withdrawnOn', { ...values, end: formatDayOf(withdrawnAt) })
    : t('privacy.acceptedOn', values);
}

function Heading({ text }: { text: string }) {
  return (
    <Text style={styles.heading} accessibilityRole="header">
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 18, fontWeight: '700', color: colors.text },
  consent: { gap: 8 },
  name: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text },
});
