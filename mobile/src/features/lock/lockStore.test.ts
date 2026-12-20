import { useSessionStore } from '@/store/session';
import { deleteItemAsync, setItemAsync, stored } from '@/testing/fakeSecureStore';
import { signedInBody, startFakeServer } from '@/testing/fakeServer';
import { useLockStore } from './lockStore';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));

const PIN = '2580';
const MINUTE = 60_000;
const START = 1_000_000_000;

const lock = () => useLockStore.getState();
/** As the lock screen does it. */
async function enter(pin: string) {
  const triesLeft = await lock().checkPin(pin);
  if (triesLeft === null) lock().unlock();
  return triesLeft;
}
const savedLock = () => JSON.parse(stored.get('app-lock') ?? 'null');
const nextTick = () => new Promise<void>((resolve) => setImmediate(() => resolve()));

/** Closes the app and opens it again, with only what was saved on the phone. */
async function restartApp() {
  useSessionStore.setState({ status: 'loading', session: null });
  useLockStore.setState(useLockStore.getInitialState(), true);
  await useSessionStore.getState().restore();
  await nextTick();
}

beforeEach(async () => {
  await useSessionStore.getState().end();
  stored.clear();
  startFakeServer({ 'POST /v1/auth/sign-out': { status: 204 } });
  await useSessionStore.getState().start(signedInBody);
  expect(lock().status).toBe('setup');
  await lock().setUp(PIN, false);
});

describe('time in the background', () => {
  const awayFor = (milliseconds: number) => {
    lock().leave('background', START);
    lock().comeBack(START + milliseconds);
    return lock().status;
  };

  it('locks after more than 5 minutes', () => {
    expect(awayFor(5 * MINUTE)).toBe('unlocked');
    expect(awayFor(5 * MINUTE + 1)).toBe('locked');
  });

  it('does not add up short absences', () => {
    expect(awayFor(3 * MINUTE)).toBe('unlocked');
    lock().leave('background', START + 4 * MINUTE);
    lock().comeBack(START + 7 * MINUTE);
    expect(lock().status).toBe('unlocked');
  });

  it('counts from the first moment in the background', () => {
    lock().leave('inactive', START);
    lock().leave('background', START);
    lock().leave('background', START + 4 * MINUTE);
    lock().comeBack(START + 6 * MINUTE);
    expect(lock().status).toBe('locked');
  });

  it('locks when the clock was set back', () => {
    expect(awayFor(-MINUTE)).toBe('locked');
  });

  it('does not count time when the app was only partly hidden', () => {
    lock().leave('inactive', START);
    lock().comeBack(START + 10 * MINUTE);
    expect(lock().status).toBe('unlocked');
  });

  it('hides the app while it is away', () => {
    lock().leave('inactive');
    expect(lock().isCovered).toBe(true);
    lock().comeBack();
    expect(lock().isCovered).toBe(false);
  });
});

describe('the PIN', () => {
  it('is saved only as a salted hash', () => {
    expect(savedLock()).toMatchObject({ hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(stored.get('app-lock')).not.toContain(`"${PIN}"`);
  });

  it('is asked for after a restart', async () => {
    await restartApp();
    expect(lock()).toMatchObject({ status: 'locked', hasOpened: false });
    expect(await enter('9999')).toBe(4);
    expect(lock().status).toBe('locked');
    expect(await enter(PIN)).toBeNull();
    expect(lock()).toMatchObject({ status: 'unlocked', hasOpened: true });
  });

  it('gives no extra tries after a restart, and all of them back after a right one', async () => {
    await restartApp();
    await enter('9999');
    await enter('9999');
    await restartApp();
    expect(await enter('9999')).toBe(2);
    await enter(PIN);
    await restartApp();
    expect(await enter('9999')).toBe(4);
  });

  it('signs out after 5 wrong tries', async () => {
    await restartApp();
    for (let attempt = 0; attempt < 5; attempt++) await enter('9999');
    await nextTick();
    expect(useSessionStore.getState()).toMatchObject({
      status: 'signedOut',
      endedBecause: 'expired',
    });
    expect([...stored.keys()]).toEqual([]);
  });

  it('signs out on launch if the app was closed right after the fifth wrong try', async () => {
    stored.set('app-lock', JSON.stringify({ ...savedLock(), wrongPins: 5 }));
    await restartApp();
    await nextTick();
    expect(useSessionStore.getState().status).toBe('signedOut');
  });

  it('is not set when it cannot be saved', async () => {
    useLockStore.setState({ status: 'setup', lock: null });
    setItemAsync.mockRejectedValueOnce(new Error('full'));
    await expect(lock().setUp(PIN, false)).rejects.toThrow();
    expect(lock().status).toBe('setup');
  });
});

describe('the saved lock', () => {
  it('signs out rather than open when it cannot be read', async () => {
    stored.set('app-lock', '{"broken');
    await restartApp();
    await nextTick();
    expect(useSessionStore.getState().status).toBe('signedOut');
  });

  it('is removed on sign-out, and a new one is chosen after signing in', async () => {
    await useSessionStore.getState().end();
    await nextTick();
    expect(deleteItemAsync).toHaveBeenCalledWith('app-lock', expect.anything());
    expect(stored.has('app-lock')).toBe(false);
    await useSessionStore.getState().start(signedInBody);
    expect(lock().status).toBe('setup');
  });
});
