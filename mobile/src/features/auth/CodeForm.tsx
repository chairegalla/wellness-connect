import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { ApiError } from '@/lib/api';
import { errorText } from './errorText';
import { useSecondsLeft } from './useSecondsLeft';
import { maskMobile } from './validation';

const CODE_LENGTH = 6;
const RESEND_AFTER_MS = 30_000;
const DEFAULT_LOCK_SECONDS = 15 * 60;

type Props = {
  mobile: string;
  submitLabel: string;
  /** Sends another code. The first one was sent before this form opened. */
  sendCode: () => Promise<void>;
  confirm: (code: string) => Promise<void>;
  /** The code was accepted, but what comes after it failed and can be tried again without one. */
  isVerified?: boolean;
  /** Says who has to enter the code, and why. */
  intro?: string;
  /** Replaces the advice never to share the code. */
  footnote?: string;
  /** More actions below the form. */
  children?: ReactNode;
};

/** Asks for the code that was sent to a mobile number. */
export function CodeForm(props: Props) {
  const { mobile, submitLabel, sendCode, confirm, isVerified = false } = props;
  const { intro, footnote, children } = props;
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [isInvalid, setIsInvalid] = useState(false);
  const [resendAt, setResendAt] = useState(() => Date.now() + RESEND_AFTER_MS);
  const [lockedUntil, setLockedUntil] = useState(0);
  const resendIn = useSecondsLeft(resendAt);
  const isLocked = useSecondsLeft(lockedUntil) > 0;

  const noteLock = (error: unknown) => {
    if (!(error instanceof ApiError)) return;
    const until = Date.now() + (error.body?.retryAfterSeconds ?? DEFAULT_LOCK_SECONDS) * 1000;
    if (error.code === 'OTP_LOCKED') setLockedUntil(until);
    // The code that came last still works.
    if (error.code === 'OTP_LIMIT_REACHED') setResendAt(until);
  };

  const verify = useMutation({
    mutationFn: () => confirm(code),
    onError: (error) => {
      noteLock(error);
      setCode('');
    },
  });

  const resend = useMutation({
    mutationFn: sendCode,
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
    <Screen footer={<Body muted>{footnote ?? t('verify.neverShare')}</Body>}>
      {isVerified ? (
        <Body>{t('verify.verified')}</Body>
      ) : (
        <>
          {intro ? <Body>{intro}</Body> : null}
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
        label={isVerified && !verify.isPending ? t('common.tryAgain') : submitLabel}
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
      {children}
    </Screen>
  );
}
