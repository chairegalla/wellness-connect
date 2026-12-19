import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

const SESSION_KEY = 'session';

const storedSessionSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  accountId: z.string(),
  profileId: z.string(),
});

/** Everything kept on the phone between launches. Names and health data are never added here. */
export type StoredSession = z.infer<typeof storedSessionSchema>;

/** Encrypted by the phone, readable only while it is unlocked, and never copied to another one. */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** Returns null if there is no session, or if it can no longer be read. */
export async function loadSession(): Promise<StoredSession | null> {
  try {
    const saved = await SecureStore.getItemAsync(SESSION_KEY, OPTIONS);
    return saved ? storedSessionSchema.parse(JSON.parse(saved)) : null;
  } catch {
    return null;
  }
}

let lastWrite: Promise<void> = Promise.resolve();

/** Saves the session, or removes it when given null. Writes happen in the order they were asked. */
export function saveSession(session: StoredSession | null): Promise<void> {
  lastWrite = lastWrite.then(async () => {
    try {
      if (session) await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session), OPTIONS);
      else await SecureStore.deleteItemAsync(SESSION_KEY, OPTIONS);
    } catch {
      // An old refresh token left behind would look stolen when it is next used, which signs the
      // patient out everywhere. Without one, they only have to sign in again on this phone.
      await SecureStore.deleteItemAsync(SESSION_KEY, OPTIONS).catch(() => undefined);
    }
  });
  return lastWrite;
}
