import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Choice } from '@/components/ui/Choice';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { register, usePolicyVersions, type Acceptance } from '@/features/auth/authApi';
import { errorText } from '@/features/auth/errorText';
import { useRegistrationStore, type Details } from '@/features/auth/registration';
import { Steps } from '@/features/auth/Steps';
import { errorCode } from '@/lib/api';
import { PRIVACY_URL, TERMS_URL } from '@/lib/config';

type Verified = { verificationToken: string; details: Details };

export default function ConsentScreen() {
  // Kept from the first render: registering clears the store just before this screen closes.
  const [verified] = useState<Verified | null>(() => {
    const { verificationToken, details } = useRegistrationStore.getState();
    return verificationToken && details ? { verificationToken, details } : null;
  });
  return verified ? <ConsentForm {...verified} /> : <Redirect href="/sign-in" />;
}

function ConsentForm({ verificationToken, details }: Verified) {
  const { t } = useTranslation();
  const router = useRouter();
  const policies = usePolicyVersions();
  const versions = policies.data;
  // The version on the screen when each box was ticked, so that a tick never covers a newer text.
  const [terms, setTerms] = useState<string | null>(null);
  const [privacy, setPrivacy] = useState<string | null>(null);
  const [acceptsPromotions, setAcceptsPromotions] = useState(false);

  const create = useMutation({
    mutationFn: (acceptance: Acceptance) => register(verificationToken, details, acceptance),
    onError: (error) => {
      if (errorCode(error) === 'CONSENT_REQUIRED') void policies.refetch();
    },
  });

  const isAccepted =
    versions !== undefined && terms === versions.terms && privacy === versions.privacy;
  const mustVerifyAgain = errorCode(create.error) === 'VERIFICATION_EXPIRED';
  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);
  const submit = () => {
    if (isAccepted && !create.isPending) create.mutate({ versions, acceptsPromotions });
  };

  return (
    <Screen
      footer={
        <>
          {create.error ? <Notice tone="danger" text={errorText(t, create.error)} /> : null}
          {mustVerifyAgain ? (
            <Button label={t('consent.verifyAgain')} onPress={() => router.dismissTo('/sign-in')} />
          ) : (
            <Button
              label={t('consent.submit')}
              onPress={submit}
              disabled={!isAccepted}
              busy={create.isPending}
            />
          )}
          {isAccepted ? null : <Body muted>{t('consent.submitHint')}</Body>}
        </>
      }
    >
      <Steps current="consent" />
      {policies.isPending ? <Body muted>{t('consent.loading')}</Body> : null}
      {policies.isError && !versions ? (
        <>
          <Notice tone="danger" text={errorText(t, policies.error)} />
          <Button
            variant="secondary"
            label={t('common.tryAgain')}
            onPress={() => void policies.refetch()}
            busy={policies.isFetching}
          />
        </>
      ) : null}
      {versions ? (
        <>
          <Choice
            kind="checkbox"
            label={t('consent.terms', { version: versions.terms })}
            checked={terms === versions.terms}
            onPress={() => setTerms(terms === versions.terms ? null : versions.terms)}
          />
          <Button variant="link" label={t('consent.readTerms')} onPress={() => open(TERMS_URL)} />
          <Choice
            kind="checkbox"
            label={t('consent.privacy', { version: versions.privacy })}
            checked={privacy === versions.privacy}
            onPress={() => setPrivacy(privacy === versions.privacy ? null : versions.privacy)}
          />
          <Button
            variant="link"
            label={t('consent.readPrivacy')}
            onPress={() => open(PRIVACY_URL)}
          />
          <Choice
            kind="checkbox"
            label={t('consent.promotions')}
            checked={acceptsPromotions}
            onPress={() => setAcceptsPromotions(!acceptsPromotions)}
          />
        </>
      ) : null}
    </Screen>
  );
}
