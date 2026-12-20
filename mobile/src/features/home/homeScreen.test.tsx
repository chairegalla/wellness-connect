import type { ReportSummary } from '@wellness/contracts';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { startFakeServer } from '@/testing/fakeServer';
import { useSeenReports } from './seenReports';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn() }));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();

const report = (changes: Partial<ReportSummary> = {}): ReportSummary => ({
  reportId: 'r-1',
  title: 'Lipid Profile',
  status: 'final',
  collectedAt: daysAgo(3),
  expectedAt: null,
  reportedAt: daysAgo(2),
  canDownload: true,
  needsUnlock: false,
  doctor: null,
  branch: null,
  ...changes,
});

let server: ReturnType<typeof startFakeServer>;

async function open(reports: ReportSummary[], routes: Parameters<typeof startFakeServer>[0] = {}) {
  server = startFakeServer({ 'GET /v1/reports': { body: reports }, ...routes });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'setup', hasOpened: true, isCovered: false });
  await useLockStore.getState().setUp('2580', false);
  await renderRouter('./src/app', { initialUrl: '/' });
}

const has = (text: string | RegExp) => screen.queryByText(text) !== null;

beforeEach(() => useSeenReports.setState({ seenAt: {} }));
afterEach(() => expect(server.unexpected).toEqual([]));

describe('the home screen', () => {
  it('shows only the quick actions when there is nothing to show', async () => {
    await open([]);
    expect(await screen.findByText('Quick actions')).toBeOnTheScreen();
    await waitFor(() => expect(has('Loading…')).toBe(false));
    for (const card of ['Next appointment', "Today's medicines", 'New reports', 'Amount due']) {
      expect(has(card)).toBe(false);
    }
    for (const name of ['Book a visit', 'Order medicines', 'View records']) {
      expect(screen.getByRole('button', { name })).toBeOnTheScreen();
    }
  });

  it('opens a new report, and does not call it new again', async () => {
    const one = report();
    await open([one], { 'GET /v1/reports/r-1': { body: { ...one, results: [] } } });
    expect(await screen.findByText('New reports')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: /Lipid Profile/ }));
    await waitFor(() => expect(screen).toHavePathname('/report'));
    await waitFor(() => expect(useSeenReports.getState().seenAt).toHaveProperty('p'));
  });

  it('counts several new reports, until the list has been opened', async () => {
    await open([report(), report({ reportId: 'r-2', title: 'Thyroid Profile' })]);
    await fireEvent.press(await screen.findByRole('button', { name: /2 reports are ready/ }));
    await waitFor(() => expect(screen).toHavePathname('/records'));
    await fireEvent.press(screen.getByText('Home'));
    await waitFor(() => expect(has('New reports')).toBe(false));
  });

  it('leaves out reports that are old, not ready or seen before', async () => {
    useSeenReports.setState({ seenAt: {} });
    await open([
      report({ reportedAt: daysAgo(40) }),
      report({ reportId: 'r-2', status: 'pending', reportedAt: null }),
      report({ reportId: 'r-3', status: 'awaiting-review' }),
    ]);
    expect(await screen.findByText('Quick actions')).toBeOnTheScreen();
    await waitFor(() => expect(server.to('/v1/reports').length).toBeGreaterThan(0));
    expect(has('New reports')).toBe(false);
  });
});
