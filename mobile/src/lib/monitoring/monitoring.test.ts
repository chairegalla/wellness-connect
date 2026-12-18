import * as Sentry from '@sentry/react-native';
import { monitoringOptions, startMonitoring } from './monitoring';
import { sanitizeBreadcrumb, sanitizeTransaction } from './sanitizeEvent';

const PHI = {
  fullName: 'Lakshmi Prasanna Rao',
  mobile: '+919000000001',
  dateOfBirth: '1986-03-14',
  patientId: 'MRN-100001',
  result: 'HbA1c 6.9 percent',
  allergy: 'Penicillin',
  token: 'secret-token-value',
};
const SECRETS = [...Object.values(PHI), 'Lakshmi', '9000000001', 'HbA1c'];

function expectNoPhi(text: string): void {
  for (const secret of SECRETS) expect(text).not.toContain(secret);
}

it('stays off without a DSN', () => {
  startMonitoring('');
  expect(Sentry.getClient()).toBeUndefined();
});

describe('crash reports', () => {
  let sent: string[] = [];

  beforeAll(() => {
    // The real options and the real Sentry client; only the network is replaced.
    Sentry.init({
      ...monitoringOptions('https://public@sentry.example/1'),
      enableNative: false,
      enableStallTracking: false, // Its timer would keep Jest running.
      transport: () => ({
        send: (envelope) => {
          sent.push(JSON.stringify(envelope));
          return Promise.resolve({ statusCode: 200 });
        },
        flush: () => Promise.resolve(true),
      }),
    });
  });

  beforeEach(() => {
    sent = [];
  });

  afterAll(async () => {
    await Sentry.close();
  });

  async function report(error: unknown): Promise<string> {
    Sentry.captureException(error);
    await Sentry.flush();
    return sent.join('\n');
  }

  it('contain no PHI, wherever it was attached', async () => {
    Sentry.setUser({ id: PHI.patientId, username: PHI.fullName, phone: PHI.mobile });
    Sentry.setTag('patient', PHI.fullName);
    Sentry.setExtra('report', PHI);
    Sentry.setContext('profile', PHI);
    Sentry.addBreadcrumb({ category: 'console', message: PHI.result });
    Sentry.addBreadcrumb({
      category: 'navigation',
      data: { from: '/records', to: `/records/${PHI.patientId}?name=${PHI.fullName}` },
    });
    const error = new Error(`Cannot show ${PHI.result} for ${PHI.fullName}`, {
      cause: new Error(`Allergy ${PHI.allergy}`),
    });

    const body = await report(Object.assign(error, { patient: PHI }));

    expect(body).toContain('"type":"event"');
    expect(body).toContain('"lineno":'); // The stack trace is still there to debug with.
    expect(body).toContain('/records/:id');
    expectNoPhi(body);
  });

  it('keep the message of a code error but not the data it quotes', async () => {
    const body = await report(
      new TypeError(`undefined is not a function near "${PHI.fullName}" for ${PHI.mobile}`),
    );

    expect(body).toContain('undefined is not a function');
    expectNoPhi(body);
  });

  it('contain no PHI from a captured message or a thrown object', async () => {
    Sentry.captureMessage(`Report for ${PHI.fullName}`);
    const body = await report(PHI);

    expect(body).toContain('"type":"event"');
    expectNoPhi(body);
  });
});

describe('performance reports', () => {
  it('keep timings and screen names only', () => {
    const clean = sanitizeTransaction({
      type: 'transaction',
      transaction: `/records/${PHI.patientId}`,
      user: { username: PHI.fullName },
      contexts: {
        trace: { trace_id: 't', span_id: 's', data: { 'route.params.name': PHI.fullName } },
      },
      spans: [
        {
          span_id: 'a',
          trace_id: 't',
          start_timestamp: 1,
          timestamp: 2,
          op: 'http.client',
          description: `GET /patients?mobile=${PHI.mobile}`,
          data: { url: PHI.mobile },
        },
      ],
    });

    expect(clean).toMatchObject({ transaction: '/records/:id', spans: [{ op: 'http.client' }] });
    expectNoPhi(JSON.stringify(clean));
  });
});

describe('breadcrumbs', () => {
  it('record only navigation', () => {
    for (const category of ['console', 'fetch', 'xhr', 'touch', 'ui.click']) {
      expect(sanitizeBreadcrumb({ category, message: PHI.fullName })).toBeNull();
    }
  });
});
