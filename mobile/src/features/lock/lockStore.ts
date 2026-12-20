import * as Crypto from 'expo-crypto';
import { z } from 'zod';
import { create } from 'zustand';
import { signOut } from '@/features/auth/authApi';
import { apiCommand } from '@/lib/api';
import { readSecure, writeSecure } from '@/lib/secureStorage';
import { useSessionStore } from '@/store/session';
import { hashPin } from './pin';

const LOCK_KEY = 'app-lock';
const LOCK_AFTER_MS = 5 * 60_000;
export const MAX_WRONG_PINS = 5;

const storedLockSchema = z.object({
  salt: z.string(),
  hash: z.string(),
  usesBiometrics: z.boolean(),
  /** Shows the server, after a fingerprint, that this is the phone that signed in. */
  key: z.string(),
  /** Saved, so that restarting the app gives no extra tries. */
  wrongPins: z.number(),
});
type StoredLock = z.infer<typeof storedLockSchema>;

type LockState = {
  /** `setup` until the signed-in patient has chosen a PIN. */
  status: 'loading' | 'setup' | 'locked' | 'unlocked';
  lock: StoredLock | null;
  /** False from launch until the first unlock, when no patient data may be loaded yet. */
  hasOpened: boolean;
  /**
   * True while the app is not in front, so that patient data is not seen for a moment when a
   * locked app comes back. Android's app switcher takes its picture earlier than this: screens
   * with records need the system's own screenshot block (task 8.2).
   */
  isCovered: boolean;
  wentToBackgroundAt: number | null;
  restore: () => Promise<void>;
  setUp: (pin: string, usesBiometrics: boolean) => Promise<void>;
  /** Returns the tries left after a wrong PIN, or null if it was right. Too many sign out. */
  checkPin: (pin: string) => Promise<number | null>;
  unlock: () => void;
  leave: (state: 'inactive' | 'background', now?: number) => void;
  comeBack: (now?: number) => void;
};

export const useLockStore = create<LockState>()((set, get) => ({
  status: 'loading',
  lock: null,
  hasOpened: false,
  isCovered: false,
  wentToBackgroundAt: null,

  restore: async () => {
    try {
      const lock = await readSecure(LOCK_KEY, storedLockSchema);
      if (get().status !== 'loading') return;
      if (lock && lock.wrongPins >= MAX_WRONG_PINS) throw new Error('Too many wrong PINs');
      set({ lock, status: lock ? 'locked' : 'setup' });
    } catch {
      // Never open without the lock. Signing in again proves who this is.
      await signOut('expired');
    }
  },

  setUp: async (pin, usesBiometrics) => {
    const salt = Crypto.randomUUID();
    const key = Crypto.randomUUID() + Crypto.randomUUID();
    const lock = { salt, hash: await hashPin(pin, salt), usesBiometrics, key, wrongPins: 0 };
    // First, because without it the patient could not change anything important later.
    await apiCommand('/v1/auth/step-up/setup', { method: 'POST', body: { pin, key } });
    await writeSecure(LOCK_KEY, lock);
    if (get().status === 'setup') set({ lock, status: 'unlocked', hasOpened: true });
  },

  checkPin: async (pin) => {
    const { lock } = get();
    if (!lock) return 0;
    // Counted before it is checked, so that closing the app at the right moment gains nothing.
    const wrongPins = lock.wrongPins + 1;
    const counted = { ...lock, wrongPins };
    set({ lock: counted });
    await writeSecure(LOCK_KEY, counted).catch(() => undefined);
    if ((await hashPin(pin, lock.salt)) === lock.hash) {
      const reset = { ...lock, wrongPins: 0 };
      set({ lock: reset });
      await writeSecure(LOCK_KEY, reset).catch(() => undefined);
      return null;
    }
    if (wrongPins >= MAX_WRONG_PINS) await signOut('expired');
    return MAX_WRONG_PINS - wrongPins;
  },

  unlock: () => {
    const { status, lock } = get();
    if (status !== 'locked' || !lock) return;
    const reset = { ...lock, wrongPins: 0 };
    set({ status: 'unlocked', hasOpened: true, lock: reset });
    if (lock.wrongPins > 0) void writeSecure(LOCK_KEY, reset).catch(() => undefined);
  },

  leave: (state, now = Date.now()) => {
    const isFirst = state === 'background' && get().wentToBackgroundAt === null;
    set({ isCovered: true, ...(isFirst ? { wentToBackgroundAt: now } : {}) });
  },

  comeBack: (now = Date.now()) => {
    const { status, wentToBackgroundAt: since } = get();
    // A clock that went backwards says nothing about how long it has been.
    const isTooLong = since !== null && (now - since > LOCK_AFTER_MS || now < since);
    set({
      isCovered: false,
      wentToBackgroundAt: null,
      ...(status === 'unlocked' && isTooLong ? { status: 'locked' } : {}),
    });
  },
}));

// The lock belongs to a session: it is chosen after signing in and removed with the session.
useSessionStore.subscribe((state, previous) => {
  if (state.status === previous.status) return;
  if (state.status === 'signedOut') {
    useLockStore.setState({ status: 'loading', lock: null, hasOpened: false });
    void writeSecure(LOCK_KEY, null).catch(() => undefined);
  } else if (previous.status === 'loading') {
    void useLockStore.getState().restore();
  } else {
    useLockStore.setState({ status: 'setup', lock: null, hasOpened: false });
  }
});
