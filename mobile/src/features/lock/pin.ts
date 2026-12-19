import * as Crypto from 'expo-crypto';

export const PIN_LENGTH = 4;

/** True for the PINs people guess first: 1111, 1234 and 4321 and the like. */
export function isEasyPin(pin: string): boolean {
  const steps = [...pin].slice(1).map((digit, index) => Number(digit) - Number(pin[index]));
  return [0, 1, -1].some((step) => steps.every((value) => value === step));
}

export function hashPin(pin: string, salt: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${pin}`);
}
