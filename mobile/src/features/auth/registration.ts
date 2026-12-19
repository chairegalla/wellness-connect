import { create } from 'zustand';

export type Gender = 'female' | 'male' | 'other';

export type Details = {
  fullName: string;
  /** As typed: DD/MM/YYYY. */
  dateOfBirth: string;
  gender: Gender;
  branchId?: string;
};

type RegistrationState = {
  /** With the country code, such as +919800000000. */
  mobile: string | null;
  /** Proves the number was verified, for 15 minutes, until it is used to sign in or register. */
  verificationToken: string | null;
  details: Details | null;
  begin: (mobile: string) => void;
  setVerificationToken: (token: string | null) => void;
  setDetails: (details: Details) => void;
  clear: () => void;
};

const EMPTY = { mobile: null, verificationToken: null, details: null };

/** What a patient has entered while signing in or registering. Memory only. */
export const useRegistrationStore = create<RegistrationState>()((set) => ({
  ...EMPTY,
  // Details survive verifying the same number again, but never pass to another number.
  begin: (mobile) =>
    set((state) => ({
      mobile,
      verificationToken: null,
      details: state.mobile === mobile ? state.details : null,
    })),
  setVerificationToken: (verificationToken) => set({ verificationToken }),
  setDetails: (details) => set({ details }),
  clear: () => set(EMPTY),
}));
