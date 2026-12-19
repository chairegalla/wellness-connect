import * as LocalAuthentication from 'expo-local-authentication';

/** Whether the phone has a fingerprint or face set up that is secure enough for health data. */
export async function canUseBiometrics(): Promise<boolean> {
  const level = await LocalAuthentication.getEnrolledLevelAsync().catch(() => 0);
  return level >= LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG;
}

/** Shows the phone's own prompt. The phone's passcode is not accepted instead: the app has a PIN. */
export async function checkBiometrics(
  promptMessage: string,
  cancelLabel: string,
): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel,
    fallbackLabel: '',
    disableDeviceFallback: true,
    biometricsSecurityLevel: 'strong',
  }).catch(() => ({ success: false }));
  return result.success;
}
