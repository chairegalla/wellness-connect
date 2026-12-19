import { z } from 'zod';
import { readSecure, writeSecure } from './secureStorage';

const SESSION_KEY = 'session';

const storedSessionSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  accountId: z.string(),
  profileId: z.string(),
});

/** What is kept on the phone to stay signed in. Names and health data are never added here. */
export type StoredSession = z.infer<typeof storedSessionSchema>;

/** Returns null if there is no session, or if it can no longer be read. */
export function loadSession(): Promise<StoredSession | null> {
  return readSecure(SESSION_KEY, storedSessionSchema).catch(() => null);
}

/** Saves the session, or removes it when given null. */
export async function saveSession(session: StoredSession | null): Promise<void> {
  try {
    await writeSecure(SESSION_KEY, session);
  } catch {
    // An old refresh token left behind would look stolen when it is next used, which signs the
    // patient out everywhere. Without one, they only have to sign in again on this phone.
    await writeSecure(SESSION_KEY, null).catch(() => undefined);
  }
}
