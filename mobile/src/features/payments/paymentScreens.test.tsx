import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { files } from '@/testing/fakeFiles';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));
jest.mock('expo-file-system', () => jest.requireActual('@/testing/fakeFiles'));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

type Routes = Parameters<typeof startFakeServer>[0];

const BILLS = 'GET /v1/bills';
const BILL = 'GET /v1/bills/B-1';
const DEPOSITS = 'GET /v1/deposits';
const PAY = 'POST /v1/payments';
const PAYMENT = 'GET /v1/payments/PAY-1';
const CHECKOUT = 'POST /v1/mock-checkout/order-1';
const DAY = '2026-12-08T09:00:00+05:30';
const soon = () => new Date(Date.now() + 20 * 60_000).toISOString();
const branch = {
  branchId: 'BR-AMP',
  name: 'Wellness Hospitals - Ameerpet',
  city: 'Hyderabad',
  address: 'Ameerpet, Hyderabad',
  phone: '+914000000100',
};
const payment = (changes: object = {}) => ({
  paymentId: 'PAY-1',
  purpose: 'BILL',
  targetId: 'B-1',
  branch,
  amountPaise: 175_000,
  status: 'processing',
  failure: null,
  outcome: null,
  appointmentId: null,
  method: null,
  startedAt: DAY,
  paidAt: null,
  document: null,
  refund: null,
  checkout: null,
  ...changes,
});
const waiting = () =>
  payment({
    checkout: { gatewayOrderId: 'order-1', key: 'mock-checkout-key', expiresAt: soon() },
  });
const paid = payment({ status: 'paid', outcome: 'recorded', paidAt: DAY, document: 'receipt' });
const bill = (changes: object = {}) => ({
  billId: 'B-1',
  kind: 'lab',
  branch,
  admissionId: null,
  issuedAt: DAY,
  status: 'open',
  lines: [
    { description: 'Lipid profile', amountPaise: 160_000, gstPercent: 0, gstPaise: 0 },
    { description: 'Medicines', amountPaise: 40_000, gstPercent: 5, gstPaise: 2_000 },
  ],
  totalPaise: 202_000,
  insuranceCoveredPaise: 27_000,
  deposits: [],
  paidPaise: 0,
  duePaise: 175_000,
  minimumPaise: 10_000,
  paymentInProgressId: null,
  payments: [],
  ...changes,
});
const deposit = (changes: object = {}) => ({
  depositId: 'D-1',
  admissionId: 'ADM-1',
  admittedAt: DAY,
  branch,
  requestedAt: DAY,
  dueAt: '2026-12-22T18:00:00+05:30',
  status: 'open',
  requestedPaise: 1_000_000,
  paidPaise: 400_000,
  duePaise: 600_000,
  minimumPaise: 10_000,
  paymentInProgressId: null,
  payments: [],
  ...changes,
});
const refused = (code: string, more: object = {}) => ({ status: 409, body: { code, ...more } });

let server: ReturnType<typeof startFakeServer>;

async function open(path: string, routes: Routes) {
  server = startFakeServer(routes);
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  stored.set('session', JSON.stringify(session));
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'unlocked', hasOpened: true, isCovered: false });
  await renderRouter('./src/app', { initialUrl: path });
}

const press = async (name: string | RegExp, role: 'button' | 'radio' = 'button') =>
  await fireEvent.press(await screen.findByRole(role, { name }));
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text, {}, { timeout: 8_000 })).toBeOnTheScreen();
const has = (text: string | RegExp) => screen.queryByText(text) !== null;
const sent = (path: string) => server.to(path).filter(({ method }) => method === 'POST');

beforeEach(() => {
  stored.clear();
  files.clear();
});
afterEach(() => expect(server.unexpected).toEqual([]));

describe('the bills', () => {
  it('are on the home screen as one amount, and open from there', async () => {
    await open('/', {
      [BILLS]: { body: { outstanding: [bill()], paid: [] } },
      [DEPOSITS]: { body: { deposits: [deposit(), deposit({ status: 'paid', duePaise: 0 })] } },
    });
    await press('₹7,750. 2 open bills and requests');
    await see('Advance payments requested');
    const name = '₹1,750. Lab tests. Ameerpet · 8 Dec 2026. Bill B-1. To pay';
    expect(screen.getByRole('button', { name })).toBeOnTheScreen();
    expect(server.to('/v1/bills')[0]!.profileId).toBe('p');
  });

  it('show paid ones and refunds too', async () => {
    const refund = { amountPaise: 175_000, status: 'processed', processedAt: DAY };
    await open('/bills', {
      [BILLS]: { body: { outstanding: [], paid: [bill({ status: 'paid', duePaise: 0 })] } },
      [DEPOSITS]: { body: { deposits: [] } },
      'GET /v1/payments': { body: { payments: [{ ...paid, refund }] } },
    });
    await see('There is nothing to pay.');
    await press('Paid', 'radio');
    expect(await screen.findByRole('button', { name: /^₹2,020\..*Paid$/ })).toBeOnTheScreen();
    await press('Payments', 'radio');
    const name = /^₹1,750\. Hospital bill\..*Refunded on 8 Dec 2026$/;
    expect(await screen.findByRole('button', { name })).toBeOnTheScreen();
  });
});

describe('paying a bill', () => {
  it('shows the charges, and is paid only once the backend says so', async () => {
    await open('/bill?id=B-1', {
      [BILL]: [{ body: bill() }, { body: bill({ status: 'paid', duePaise: 0 }) }],
      [PAY]: { status: 201, body: waiting() },
      [CHECKOUT]: { status: 204 },
      [PAYMENT]: [{ body: waiting() }, { body: payment() }, { body: paid }],
      'GET /v1/payments/PAY-1/receipt': { body: '%PDF-receipt' },
    });
    await see('Medicines, with 5% GST of ₹20');
    await see('− ₹270');
    await press('Pay ₹1,750');
    await see(/^Test checkout: no money is taken/);
    expect(sent('/v1/payments')[0]!.body).toEqual({
      purpose: 'BILL',
      targetId: 'B-1',
      amountPaise: 175_000,
    });

    await press('Pay (test)');
    await see(/^Payment processing\./);
    expect(has('Paid')).toBe(false);
    await see('Your payment has been received. Thank you.');
    await press('Open receipt');
    // The tests run as on an iPhone, which opens it in the share sheet.
    await see(/no longer protected by this app/);
    await press('Open receipt');
    await waitFor(() => expect([...files.values()]).toEqual(['%PDF-receipt']));
  });

  it('takes a part between the smallest amount and what is due', async () => {
    await open('/bill?id=B-1', {
      [BILL]: { body: bill() },
      [PAY]: [refused('AMOUNT_TOO_HIGH', { minimumPaise: 1, duePaise: 2 }), { body: waiting() }],
      [PAYMENT]: { body: waiting() },
    });
    await press('Pay part of it');
    const enter = async (amount: string) => {
      await fireEvent.changeText(screen.getByLabelText('Amount in rupees'), amount);
      await press('Pay this amount');
    };
    for (const wrong of ['99', '1,751', 'abc']) {
      await enter(wrong);
      await see('Enter an amount from ₹100 to ₹1,750.');
    }
    expect(sent('/v1/payments')).toEqual([]);
    await enter('500.50');
    await see(/^This is more than what is due now/);
    await enter('500.50');
    await see(/^Test checkout/);
    expect(sent('/v1/payments')[0]!.body).toMatchObject({ amountPaise: 50_050 });

    await act(async () => router.back());
    await see('Pay part of it');
    expect(has('Pay this amount')).toBe(false);
  });

  it('can be tried again after it failed', async () => {
    const failed = payment({ status: 'failed', failure: 'declined' });
    await open('/bill?id=B-1', {
      [BILL]: { body: bill() },
      [PAY]: { status: 201, body: waiting() },
      [CHECKOUT]: { status: 204 },
      [PAYMENT]: [{ body: waiting() }, { body: failed }],
    });
    await press('Pay ₹1,750');
    await press('Let the payment fail (test)');
    await see(/^The bank refused the payment/);
    await press('Try again');
    expect(await screen.findByRole('button', { name: 'Pay ₹1,750' })).toBeOnTheScreen();
  });

  it('is given up when the patient closes the checkout', async () => {
    const cancelled = payment({ status: 'failed', failure: 'cancelled' });
    await open('/payment?id=PAY-1', {
      [PAYMENT]: [{ body: waiting() }, { body: cancelled }],
      'POST /v1/payments/PAY-1/cancel': { body: cancelled },
    });
    await press('Do not pay now');
    await see('You did not pay. You can try again.');
  });

  it('cannot be started twice', async () => {
    await open('/bill?id=B-1', {
      [BILL]: { body: bill({ paymentInProgressId: 'PAY-1' }) },
      [PAYMENT]: { body: payment() },
    });
    await see(/^A payment is being processed/);
    expect(screen.queryByRole('button', { name: /^Pay / })).toBeNull();
    await press('View this payment');
    await see(/^Payment processing\./);
  });

  it('opens the payment that someone else in the family just started', async () => {
    await open('/bill?id=B-1', {
      [BILL]: { body: bill() },
      [PAY]: refused('PAYMENT_IN_PROGRESS', { paymentId: 'PAY-1' }),
      [PAYMENT]: { body: payment() },
    });
    await press('Pay ₹1,750');
    await see(/^Payment processing\./);
  });
});

it('shows an advance payment request with what was paid of it', async () => {
  await open('/deposit?id=D-1', { [DEPOSITS]: { body: { deposits: [deposit()] } } });
  await see('₹10,000');
  await see('₹4,000');
  await see('ADM-1');
  expect(screen.getByRole('button', { name: 'Pay ₹6,000' })).toBeOnTheScreen();
});

describe('paying for a pharmacy order', () => {
  it('leads back to the order, and says when only a part is refunded', async () => {
    const order = { purpose: 'PHARMACY_ORDER', targetId: 'O-1' };
    const refund = { amountPaise: 5_000, status: 'started', processedAt: null };
    await open('/payment?id=PAY-1', {
      [PAYMENT]: { body: { ...paid, ...order, refund } },
      'GET /v1/pharmacy/orders/O-1': {
        status: 404,
        body: { code: 'ORDER_NOT_FOUND', message: '' },
      },
    });
    await see('Your payment has been received. A part of it goes back to you.');
    await press('View the order');
    await see('We could not find this order.');
    expect(screen).toHavePathname('/order');
  });
});

describe('paying for an appointment', () => {
  const DOCTOR = {
    doctorId: 'DR-004',
    name: 'Dr. Arjun Reddy',
    photoUrl: null,
    gender: 'male',
    specialty: 'Cardiology',
    qualifications: [],
    experienceYears: 18,
    languages: [],
    fees: [{ branchId: 'BR-AMP', mode: 'in-person', amountPaise: 120_000 }],
    branches: [{ ...branch, emergencyPhone: '+914000000108', mapLocation: null, departments: [] }],
    slots: [
      {
        slotId: 'SL-1',
        branchId: 'BR-AMP',
        mode: 'in-person',
        startsAt: new Date(Date.now() + 86_400_000).toISOString(),
        endsAt: new Date(Date.now() + 87_300_000).toISOString(),
      },
    ],
  };
  const held = {
    status: 'awaiting-payment',
    holdId: 'H-1',
    amountPaise: 120_000,
    expiresAt: soon(),
  };
  const fee = { purpose: 'APPOINTMENT', targetId: 'H-1', amountPaise: 120_000 };

  it('books the time once the payment has arrived', async () => {
    const booked = { ...paid, ...fee, outcome: 'booked', appointmentId: 'AP-9' };
    await open('/book?doctorId=DR-004', {
      'GET /v1/doctors/DR-004': { body: DOCTOR },
      'POST /v1/appointments': { status: 201, body: held },
      [PAY]: { status: 201, body: { ...waiting(), ...fee } },
      [CHECKOUT]: { status: 204 },
      [PAYMENT]: [{ body: { ...waiting(), ...fee } }, { body: booked }],
    });
    await press(/ (am|pm)$/, 'radio');
    await see('₹1,200, to pay at the branch');
    await press('Now', 'radio');
    await see(/^We keep this time for you/);
    await press('Continue to payment');
    await press('Pay (test)');
    await see(/your appointment is booked\.$/);

    expect(sent('/v1/appointments')[0]!.body).toMatchObject({ slotId: 'SL-1', payment: 'now' });
    expect(sent('/v1/payments')[0]!.body).toEqual({ purpose: 'APPOINTMENT', targetId: 'H-1' });
    await press('View the appointment');
    expect(screen).toHavePathname('/appointment');
  });

  it('says that the money goes back when it came too late', async () => {
    const refund = { amountPaise: 120_000, status: 'started', processedAt: null };
    await open('/payment?id=PAY-1', {
      [PAYMENT]: { body: { ...paid, ...fee, outcome: 'refunded', refund, document: null } },
    });
    await see('This payment came too late or was not needed. All of it goes back to you.');
    await see('Refund started');
  });
});
