import type { DataExport } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { openURL } from 'expo-linking';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { CodeForm } from '@/features/auth/CodeForm';
import { errorText } from '@/features/auth/errorText';
import { useDataExport, useDownloadExport, useRequestExport } from '@/features/privacy/privacyApi';
import { useOwnProfile } from '@/features/profile/profileApi';
import { formatDateTime } from '@/lib/dates';

// Task 15.4 adds the fingerprint or PIN check that has to come before the download.
export default function DownloadDataScreen() {
  const { t } = useTranslation();
  const current = useDataExport();
  if (current.data?.status === 'ready') return <Ready key={current.data.id} copy={current.data} />;
  return (
    <Screen>
      <Body>{t('downloadData.contents')}</Body>
      {current.data === undefined ? <QueryStatus query={current} /> : null}
      {current.data === null ? <Request /> : null}
      {current.data ? (
        <Notice
          tone="info"
          text={t('downloadData.preparing', { time: formatDateTime(current.data.readyBy) })}
        />
      ) : null}
      <Body muted>{t('downloadData.reports')}</Body>
    </Screen>
  );
}

function Request() {
  const { t } = useTranslation();
  const ask = useRequestExport();
  return (
    <>
      <Body>{t('downloadData.intro')}</Body>
      {ask.error ? <Notice tone="danger" text={errorText(t, ask.error)} /> : null}
      <Button label={t('downloadData.request')} onPress={() => ask.mutate()} busy={ask.isPending} />
    </>
  );
}

function Ready({ copy }: { copy: DataExport }) {
  const { t } = useTranslation();
  const profile = useOwnProfile();
  const { sendCode, getLink } = useDownloadExport(copy.id);
  const [step, setStep] = useState<'start' | 'code' | 'done'>('start');
  const send = useMutation({ mutationFn: sendCode, onSuccess: () => setStep('code') });
  const mobile = profile.data?.mobile;

  if (step === 'code' && mobile) {
    return (
      <CodeForm
        mobile={mobile}
        submitLabel={t('downloadData.download')}
        sendCode={sendCode}
        confirm={async (code) => {
          // The browser downloads it, so that the patient can find the file later.
          await openURL(await getLink(code));
          setStep('done');
        }}
      />
    );
  }
  return (
    <Screen>
      <Body>{t('downloadData.contents')}</Body>
      <Notice
        tone="info"
        text={
          step === 'done'
            ? t('downloadData.started')
            : t('downloadData.ready', { time: copy.expiresAt && formatDateTime(copy.expiresAt) })
        }
      />
      <Body>{t('downloadData.keepSafe')}</Body>
      {send.error ? <Notice tone="danger" text={errorText(t, send.error)} /> : null}
      {mobile ? (
        <Button
          label={step === 'done' ? t('downloadData.again') : t('downloadData.verify')}
          onPress={() => send.mutate()}
          busy={send.isPending}
        />
      ) : (
        <QueryStatus query={profile} />
      )}
      <Body muted>{t('downloadData.reports')}</Body>
    </Screen>
  );
}
