import type { StepUpProof } from '@wellness/contracts';
import { useMutation } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { checkBiometrics } from './biometrics';
import { useLockStore } from './lockStore';
import { PinField } from './PinField';

type Props = {
  /** Shown in the phone's own fingerprint prompt. */
  prompt: string;
  /** With what the server can check too. */
  onConfirmed: (proof: StepUpProof) => void;
  /** False after a failure, so that the fingerprint prompt does not open again by itself. */
  asksAtOnce?: boolean;
};

/** Asks for the fingerprint or the app PIN, to open the app or something that needs more care. */
export function ConfirmIdentity({ prompt, onConfirmed, asksAtOnce = true }: Props) {
  const { t } = useTranslation();
  const usesBiometrics = useLockStore((state) => state.lock?.usesBiometrics ?? false);
  const pin = useMutation({
    mutationFn: (digits: string) => useLockStore.getState().checkPin(digits),
    onSuccess: (triesLeft, digits) => {
      if (triesLeft === null) onConfirmed({ pin: digits });
    },
  });

  const askBiometrics = useCallback(async () => {
    if (!(await checkBiometrics(prompt, t('lock.usePin')))) return;
    const key = useLockStore.getState().lock?.key;
    if (key) onConfirmed({ key });
  }, [prompt, t, onConfirmed]);

  useEffect(() => {
    if (usesBiometrics && asksAtOnce) void askBiometrics();
  }, [usesBiometrics, asksAtOnce, askBiometrics]);

  const triesLeft = pin.data ?? null;
  return (
    <>
      {usesBiometrics ? (
        <Button label={t('lock.useBiometrics')} onPress={() => void askBiometrics()} />
      ) : null}
      <PinField
        label={t('lock.pin')}
        autoFocus={!usesBiometrics}
        onComplete={(digits) => {
          if (!pin.isPending) pin.mutate(digits);
        }}
        error={
          triesLeft !== null && !pin.isPending
            ? t('lock.wrongPin', { count: triesLeft })
            : undefined
        }
      />
    </>
  );
}
