import type { SessionTokens, SignedIn } from '@wellness/contracts';
import { create } from 'zustand';
import { loadSession, saveSession, type StoredSession } from '@/lib/sessionStorage';

/** Why a session ended without the patient signing out, so that the sign-in screen can say so. */
export type EndReason = 'expired' | 'deleted';
export type FoundRecord = { fullName: string; hisPatientId: string };

type SessionState = {
  /** `loading` until the saved session has been read. */
  status: 'loading' | 'signedOut' | 'signedIn';
  session: StoredSession | null;
  /** The profile whose data every screen shows (family-profiles spec). Null until sign-in. */
  activeProfileId: string | null;
  /** The hospital record linked by registration, until the patient has seen it. Memory only. */
  foundRecord: FoundRecord | null;
  endedBecause: EndReason | null;
  restore: () => Promise<void>;
  start: (signedIn: SignedIn, foundRecord?: FoundRecord) => Promise<void>;
  replaceTokens: (tokens: SessionTokens) => Promise<void>;
  setActiveProfile: (profileId: string) => void;
  dismissFoundRecord: () => void;
  end: (reason?: EndReason) => Promise<void>;
};

export const useSessionStore = create<SessionState>()((set, get) => ({
  status: 'loading',
  session: null,
  activeProfileId: null,
  foundRecord: null,
  endedBecause: null,

  restore: async () => {
    const session = await loadSession();
    if (get().status !== 'loading') return;
    set({
      status: session ? 'signedIn' : 'signedOut',
      session,
      activeProfileId: session?.profileId ?? null,
    });
  },

  start: async ({ accessToken, refreshToken, accountId, profile }, foundRecord) => {
    const session = { accessToken, refreshToken, accountId, profileId: profile.id };
    await saveSession(session);
    set({
      status: 'signedIn',
      session,
      activeProfileId: profile.id,
      foundRecord: foundRecord ?? null,
      endedBecause: null,
    });
  },

  replaceTokens: async ({ accessToken, refreshToken }) => {
    const { session: current } = get();
    if (!current) return;
    const session = { ...current, accessToken, refreshToken };
    set({ session });
    await saveSession(session);
  },

  setActiveProfile: (profileId) => set({ activeProfileId: profileId }),
  dismissFoundRecord: () => set({ foundRecord: null }),

  end: async (reason) => {
    set({
      status: 'signedOut',
      session: null,
      activeProfileId: null,
      foundRecord: null,
      endedBecause: reason ?? null,
    });
    await saveSession(null);
  },
}));
