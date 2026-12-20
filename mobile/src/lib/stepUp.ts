import { create } from 'zustand';
import { useSessionStore } from '@/store/session';

type Pass = { token: string; expiresAt: number };

type StepUpState = {
  /** From the server, after the PIN or the fingerprint was checked. Memory only. */
  pass: Pass | null;
  /** True while the patient is asked. The app then shows `StepUpScreen`. */
  isAsking: boolean;
  confirm: (token: string, expiresInSeconds: number) => void;
  cancel: () => void;
};

let waiting: { promise: Promise<boolean>; resolve: (isConfirmed: boolean) => void } | null = null;

function finish(isConfirmed: boolean) {
  waiting?.resolve(isConfirmed);
  waiting = null;
}

export const useStepUpStore = create<StepUpState>()((set) => ({
  pass: null,
  isAsking: false,
  confirm: (token, expiresInSeconds) => {
    set({ pass: { token, expiresAt: Date.now() + expiresInSeconds * 1000 }, isAsking: false });
    finish(true);
  },
  cancel: () => {
    set({ isAsking: false });
    finish(false);
  },
}));

/** Sent with every request while it lasts. The server decides which actions need it. */
export function currentPass(): string | undefined {
  const { pass } = useStepUpStore.getState();
  return pass && pass.expiresAt > Date.now() ? pass.token : undefined;
}

/** Asks for the PIN or the fingerprint. Requests that need it at the same time ask only once. */
export function askToConfirm(): Promise<boolean> {
  if (!waiting) {
    let resolve: (isConfirmed: boolean) => void = () => undefined;
    const promise = new Promise<boolean>((done) => {
      resolve = done;
    });
    waiting = { promise, resolve };
    useStepUpStore.setState({ pass: null, isAsking: true });
  }
  return waiting.promise;
}

// It belongs to one session, and nobody is left to ask when that ends.
useSessionStore.subscribe((state, previous) => {
  if (state.session?.accountId === previous.session?.accountId) return;
  useStepUpStore.setState({ pass: null, isAsking: false });
  finish(false);
});
