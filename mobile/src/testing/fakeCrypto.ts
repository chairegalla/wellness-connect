const { createHash, randomUUID: nodeRandomUUID } = jest.requireActual('node:crypto');

/** Stands in for the phone's cryptography: `jest.mock('expo-crypto', ...)`. */
export const CryptoDigestAlgorithm = { SHA256: 'SHA-256' };
export const randomUUID = (): string => nodeRandomUUID();
export const digestStringAsync = async (_algorithm: string, text: string): Promise<string> =>
  createHash('sha256').update(text).digest('hex');
