import { useState } from 'react';
import { TextField } from '@/components/ui/TextField';
import { PIN_LENGTH } from './pin';

type Props = {
  label: string;
  error?: string;
  autoFocus?: boolean;
  /**
   * Called as soon as the last digit is typed. The field is then emptied, but never disabled:
   * that would close the keyboard between two tries.
   */
  onComplete: (pin: string) => void;
};

export function PinField({ label, error, autoFocus, onComplete }: Props) {
  const [digits, setDigits] = useState('');

  const change = (text: string) => {
    const next = text.replace(/\D/g, '').slice(0, PIN_LENGTH);
    const isComplete = next.length === PIN_LENGTH;
    setDigits(isComplete ? '' : next);
    if (isComplete) onComplete(next);
  };

  return (
    <TextField
      label={label}
      large
      secureTextEntry
      autoFocus={autoFocus}
      keyboardType="number-pad"
      autoComplete="off"
      importantForAutofill="no"
      value={digits}
      onChangeText={change}
      error={error}
    />
  );
}
