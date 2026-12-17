import { create } from 'zustand';

type SessionState = {
  /** The profile whose data every screen shows (family-profiles spec). Null until sign-in. */
  activeProfileId: string | null;
  setActiveProfile: (profileId: string) => void;
  clear: () => void;
};

// Kept in memory only; nothing here is written to device storage.
export const useSessionStore = create<SessionState>()((set) => ({
  activeProfileId: null,
  setActiveProfile: (profileId) => set({ activeProfileId: profileId }),
  clear: () => set({ activeProfileId: null }),
}));
