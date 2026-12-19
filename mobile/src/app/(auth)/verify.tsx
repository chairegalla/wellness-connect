import { useMutation } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { requestCode, signIn, verifyCode } from '@/features/auth/authApi';
import { errorText } from '@/features/auth/errorText';
import { useRegistrationStore } from '@/features/auth/registration';
import { useSecondsLeft } from '@/features/auth/useSecondsLeft';
import { maskMobile } from '@/features/auth/validation';
import { ApiError } from '@/lib/api';

const CODE_LENGTH = 6;
const RESEND_AFTER_MS = 30_000;
const DEFAULT_LOCK_SECONDS = 15 * 60;

export default function VerifyScreen() {
  // Kept from the first render: signing in clears the store just before this screen closes.
  const [mobile] = useState(() => useRegistrationStore.getState().mobile);
  return mobile ? <VerifyForm mobile={mobile} /> : <Redirect href="/sign-in" />;
}

function VerifyForm({ mobile }: { mobile: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const isVerified = useRegistrationStore((state) => state.verificationToken !== null);
  const [code, setCode] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);
  const [resendAt, setResendAt] = useState(() => Date.now() + RESEND_AFTER_MS);
  const [lockedUntil, setLockedUntil] = useState(0);
  const resendIn = useSecondsLeft(resendAt);
  const isLocked = useSecondsLeft(lockedUntil) > 0;

  const noteLock = (error: unknown) => {
    if (!(error instanceof ApiError) || error.code !== 'OTP_LOCKED') return;
    const seconds = error.body?.retryAfterSeconds ?? DEFAULT_LOCK_SECONDS;
    setLockedUntil(Date.now() + seconds * 1000);
  };

  const verify = useMutation({
    mutationFn: async () => {
      // A code works once. If signing in failed after it was accepted, only that part is repeated.
      const store = useRegistrationStore.getState();
      const token = store.verificationToken ?? (await verifyCode(mobile, code));
      store.setVerificationToken(token);
      return signIn(token);
    },
    onSuccess: (hasAccount) => {
      // Otherwise the app moves to the home screen by itself, because there is a session now.
      if (!hasAccount) router.replace('/details');
    },
    onError: (error) => {
      noteLock(error);
      setCode('');
      if (error instanceof ApiError && error.code === 'VERIFICATION_EXPIRED') {
        useRegistrationStore.getState().setVerificationToken(null);
      }
    },
  });

  const resend = useMutation({
    mutationFn: () => requestCode(mobile),
    onSuccess: () => {
      setResendAt(Date.now() + RESEND_AFTER_MS);
      setCode('');
      verify.reset();
    },
    onError: noteLock,
  });

  const submit = () => {
    if (verify.isPending || isLocked) return;
    const isReady = isVerified || code.length === CODE_LENGTH;
    setIsInvalid(!isReady);
    if (!isReady) return;
    resend.reset();
    verify.mutate();
  };

  const error = resend.error ?? verify.error;
  const time = `${Math.floor(resendIn / 60)}:${String(resendIn % 60).padStart(2, '0')}`;

  return (
    <Screen footer={<Body muted>{t('verify.neverShare')}</Body>}>
      {isVerified ? (
        <Body>{t('verify.verified')}</Body>
      ) : (
        <>
          <Body>{t('verify.sentTo', { mobile: maskMobile(mobile) })}</Body>
          <TextField
            label={t('verify.code')}
            large
            autoFocus
            keyboardType="number-pad"
            autoComplete="sms-otp"
            textContentType="oneTimeCode"
            value={code}
            onChangeText={(text) => {
              setCode(text.replace(/\D/g, '').slice(0, CODE_LENGTH));
              setIsInvalid(false);
            }}
            onSubmitEditing={submit}
            error={isInvalid ? t('verify.codeInvalid') : undefined}
          />
        </>
      )}
      {error ? <Notice tone="danger" text={errorText(t, error)} /> : null}
      {resend.isSuccess && !error ? <Notice tone="info" text={t('verify.resent')} /> : null}
      <Button
        label={isVerified && !verify.isPending ? t('common.tryAgain') : t('verify.submit')}
        onPress={submit}
        busy={verify.isPending}
        disabled={isLocked}
      />
      {isVerified ? null : (
        <Button
          variant="link"
          label={resendIn > 0 ? t('verify.resendIn', { time }) : t('verify.resend')}
          onPress={() => resend.mutate()}
          busy={resend.isPending}
          disabled={resendIn > 0 || isLocked || verify.isPending}
        />
      )}
    </Screen>
  );
}
