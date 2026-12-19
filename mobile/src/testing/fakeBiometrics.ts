/** Stands in for the fingerprint reader: `jest.mock('expo-local-authentication', ...)`. */
export const SecurityLevel = { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 };
export const getEnrolledLevelAsync = jest.fn(async () => SecurityLevel.NONE);
export const authenticateAsync = jest.fn(async () => ({ success: true }));
