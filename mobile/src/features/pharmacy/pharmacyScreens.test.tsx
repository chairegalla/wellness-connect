import type {
  CartQuote,
  Medicine,
  Pharmacy,
  PharmacyOrder,
  PharmacyOrderItem,
} from '@wellness/contracts';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { files } from '@/testing/fakeFiles';
import { startFakeServer } from '@/testing/fakeServer';
import { EMPTY_CART, useCartStore, type Cart } from './cartStore';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));
jest.mock('expo-file-system', () => jest.requireActual('@/testing/fakeFiles'));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: async () => ({ assets: null }) }));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: async () => {
    const uri = 'file:///cache/ImagePicker/1.jpg';
    jest.requireActual('@/testing/fakeFiles').files.set(uri, 'photo');
    return { assets: [{ uri, mimeType: 'image/jpeg' }] };
  },
}));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

const DAY = '2026-12-18T09:00:00+05:30';
const AMEERPET = {
  branchId: 'BR-AMP',
  name: 'Wellness Hospitals - Ameerpet',
  city: 'Hyderabad',
  address: 'Ameerpet, Hyderabad',
};
const pharmacy = (changes: Partial<Pharmacy> = {}): Pharmacy => ({
  ...AMEERPET,
  phone: '+914000000150',
  delivery: {
    feePaise: 4_000,
    freeFromPaise: 50_000,
    minimumPaise: 10_000,
    coversPincode: null,
  },
  ...changes,
});
const BEGUMPET = pharmacy({ branchId: 'BR-BEG', name: 'Wellness Hospitals - Begumpet' });
const medicine = (changes: Partial<Medicine> = {}): Medicine => ({
  medicineId: 'M-1',
  name: 'Paracetamol 650 mg Tablet',
  genericName: 'Paracetamol',
  form: 'tablet',
  strength: '650 mg',
  packSize: '15 tablets',
  pricePaise: 3_200,
  prescriptionRequired: false,
  availability: 'delivery-and-pickup',
  pickupOnlyReason: null,
  inStock: true,
  ...changes,
});
const INSULIN = medicine({
  medicineId: 'M-2',
  name: 'Insulin Glargine Pen',
  prescriptionRequired: true,
  availability: 'pickup-only',
  pickupOnlyReason: 'cold-storage',
});
const quote = (changes: Partial<CartQuote> = {}): CartQuote => ({
  items: [],
  itemsPaise: 32_000,
  deliveryFeePaise: 4_000,
  totalPaise: 36_000,
  prescriptionRequired: false,
  problems: [],
  ...changes,
});
const item = (changes: Partial<PharmacyOrderItem> = {}): PharmacyOrderItem => ({
  medicineId: 'M-1',
  name: 'Paracetamol 650 mg Tablet',
  strength: '650 mg',
  packSize: '15 tablets',
  quantity: 2,
  unitPricePaise: 3_200,
  amountPaise: 6_400,
  prescriptionRequired: false,
  status: 'active',
  substitute: null,
  ...changes,
});
const order = (changes: Partial<PharmacyOrder> = {}): PharmacyOrder => ({
  orderId: 'O-1',
  status: 'placed',
  branch: AMEERPET,
  pharmacyPhone: '+914000000150',
  fulfilment: 'delivery',
  delivery: { address: '12 Lake Road', pincode: '500016' },
  items: [item()],
  deliveryFeePaise: 4_000,
  totalPaise: 10_400,
  paidPaise: 10_400,
  refundedPaise: 0,
  duePaise: 0,
  paymentInProgressId: null,
  answerBy: null,
  message: null,
  canResume: false,
  canCancel: true,
  cancelReason: null,
  pickupCode: null,
  needsOriginalPrescription: false,
  prescriptionIds: [],
  uploadIds: [],
  createdAt: DAY,
  placedAt: DAY,
  updatedAt: DAY,
  ...changes,
});
const PROFILE = {
  id: 'p',
  hisPatientId: 'MRN-1',
  fullName: 'Asha Rao',
  dateOfBirth: '1990-01-01',
  gender: 'female',
  mobile: null,
  email: null,
  address: '12 Lake Road, Ameerpet, Hyderabad 500016',
  bloodGroup: null,
  allergies: [],
  emergencyContact: null,
};

type Routes = Parameters<typeof startFakeServer>[0];
const QUOTE = 'POST /v1/pharmacy/quote';
const ORDERS = 'POST /v1/pharmacy/orders';
const ORDER = 'GET /v1/pharmacy/orders/O-1';
const BASE: Routes = {
  'GET /v1/pharmacy/branches': { body: [pharmacy(), BEGUMPET] },
  'GET /v1/profile': { body: PROFILE },
  'GET /v1/prescriptions': { body: [] },
};
let server: ReturnType<typeof startFakeServer>;

async function open(path: string, routes: Routes = {}, cart: Partial<Cart> = {}) {
  server = startFakeServer({ ...BASE, ...routes });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useCartStore.setState({ carts: { p: { ...EMPTY_CART, ...cart } } });
  useLockStore.setState({ status: 'setup', hasOpened: true, isCovered: false });
  await useLockStore.getState().setUp('2580', false);
  await renderRouter('./src/app', { initialUrl: path });
}
const openCart = (routes: Routes, cart: Partial<Cart> = {}) =>
  open('/cart', routes, { items: [{ medicine: medicine(), quantity: 2 }], ...cart });

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp, role: 'button' | 'radio' | 'checkbox' = 'button') =>
  fireEvent.press(await screen.findByRole(role, { name }));
const enter = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
const see = async (text: string | RegExp) =>
  expect((await screen.findAllByText(text))[0]).toBeOnTheScreen();
const bodies = (path: string) => server.to(path).map(({ body }) => body);

beforeEach(() => files.clear());
afterEach(() => expect(server.unexpected).toEqual([]));

describe('the pharmacy', () => {
  const SEARCH = 'POST /v1/pharmacy/medicines/search';

  it('finds medicines and puts packs in the cart', async () => {
    await open('/pharmacy', {
      [SEARCH]: {
        body: [
          medicine(),
          medicine({ medicineId: 'M-3', name: 'Syrup', inStock: false }),
          medicine({ medicineId: 'M-4', name: 'Tramadol', availability: 'counter-only' }),
          INSULIN,
        ],
      },
    });
    await enter('Search by medicine name', 'par');
    await see('₹32 a pack');
    expect(bodies('/v1/pharmacy/medicines/search')).toEqual([{ branchId: 'BR-AMP', text: 'par' }]);
    await see('Out of stock');
    await see('Only sold at the counter');
    await see('Prescription needed');
    await see('Pickup only');
    expect(screen.queryByRole('button', { name: /^Add (Syrup|Tramadol)/ })).toBeNull();
    await press('Add Paracetamol 650 mg Tablet to the cart');
    await press('One pack more of Paracetamol 650 mg Tablet');
    await press('One pack more of Paracetamol 650 mg Tablet');
    await press('One pack less of Paracetamol 650 mg Tablet');
    expect(await button('Open cart (2 packs)')).toBeOnTheScreen();
  });

  it('searches the pharmacy that the patient chooses', async () => {
    await open('/pharmacy', { [SEARCH]: { body: [] } });
    await press('Choose another pharmacy');
    await press(/Begumpet/, 'radio');
    await enter('Search by medicine name', 'xyz');
    await see(/no medicine called “xyz”/);
    expect(bodies('/v1/pharmacy/medicines/search')).toEqual([{ branchId: 'BR-BEG', text: 'xyz' }]);
  });

  it('lists the orders, and says which one waits for an answer', async () => {
    const list = {
      open: [order({ status: 'on-hold' })],
      past: [order({ orderId: 'O-2', status: 'delivered' })],
    };
    await open('/orders', { 'GET /v1/pharmacy/orders': { body: list } });
    await see('On hold · We need your answer');
    await see('Earlier orders');
    await see('Handed over');
  });
});

describe('the cart', () => {
  it('shows the delivery charges and places the order for delivery', async () => {
    await openCart({
      [QUOTE]: { body: quote() },
      [ORDERS]: { body: { orders: [order({ status: 'awaiting-payment', duePaise: 36_000 })] } },
      [ORDER]: { body: order({ status: 'awaiting-payment', duePaise: 36_000, paidPaise: 0 }) },
    });
    await see(/Delivery costs ₹40\. It is free from ₹500\. The smallest order .* ₹100\./);
    await see('₹360');
    expect(bodies('/v1/pharmacy/quote')[0]).toEqual({
      branchId: 'BR-AMP',
      items: [{ medicineId: 'M-1', quantity: 2 }],
      fulfilment: 'delivery',
      pincode: '500016',
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled());
    await press('Place order');
    expect(await button('Pay ₹360')).toBeOnTheScreen();
    expect(screen).toHavePathname('/order');
    expect(bodies('/v1/pharmacy/orders')).toEqual([
      expect.objectContaining({
        id: expect.any(String),
        fulfilment: 'delivery',
        deliveryAddress: PROFILE.address,
        pincode: '500016',
      }),
    ]);
    expect(useCartStore.getState().carts.p?.items).toEqual([]);
  });

  it('sends the same ID again for the same order, and a new one after a change', async () => {
    await openCart({ [QUOTE]: { body: quote() }, [ORDERS]: 'offline' });
    const tryToOrder = async (times: number) => {
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled(),
      );
      await press('Place order');
      await waitFor(() => expect(server.to('/v1/pharmacy/orders')).toHaveLength(times));
    };
    await tryToOrder(1);
    await see(/could not reach the hospital/);
    await tryToOrder(2);
    await press('One pack more of Paracetamol 650 mg Tablet');
    await see('3');
    await waitFor(() => expect(server.to('/v1/pharmacy/quote').length).toBeGreaterThan(1));
    await tryToOrder(3);
    const [first, second, third] = bodies('/v1/pharmacy/orders') as { id: string }[];
    expect(second!.id).toBe(first!.id);
    expect(third!.id).not.toBe(first!.id);
  });

  it('asks for no price before the PIN code is complete', async () => {
    await openCart({
      'GET /v1/profile': { body: { ...PROFILE, address: null } },
      [QUOTE]: { body: quote() },
    });
    await enter('PIN code', '5000');
    expect(await button('Place order')).toBeDisabled();
    expect(server.to('/v1/pharmacy/quote')).toEqual([]);
    await enter('PIN code', '500016');
    await see('₹360');
    // There is still no address to deliver to.
    expect(await button('Place order')).toBeDisabled();
  });

  it('shows what is missing for a delivery, and keeps pickup available', async () => {
    await openCart({
      [QUOTE]: ({ body }) => ({
        body:
          (body as { fulfilment: string }).fulfilment === 'pickup'
            ? quote({ deliveryFeePaise: 0, totalPaise: 6_400 })
            : quote({ problems: [{ code: 'BELOW_MINIMUM_ORDER', shortfallPaise: 3_600 }] }),
      }),
    });
    await see(/Add medicines for ₹36 more/);
    expect(await button('Place order')).toBeDisabled();
    await press('Pick up the whole order');
    await see(/^Pick up at .*Ameerpet, Hyderabad/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled());
  });

  it('offers only pickup outside every delivery area', async () => {
    const problem = { code: 'OUTSIDE_DELIVERY_AREA' as const, branchIds: [] };
    await openCart({ [QUOTE]: { body: quote({ problems: [problem] }) } });
    await see('This pharmacy does not deliver to this PIN code.');
    expect(screen.queryByRole('button', { name: /^Order from/ })).toBeNull();
    expect(await button('Pick up the whole order')).toBeOnTheScreen();
  });

  it('changes to a pharmacy that delivers there', async () => {
    const problem = { code: 'OUTSIDE_DELIVERY_AREA' as const, branchIds: ['BR-BEG'] };
    await openCart({
      [QUOTE]: ({ body }) => ({
        body:
          (body as { branchId: string }).branchId === 'BR-BEG'
            ? quote()
            : quote({ problems: [problem] }),
      }),
    });
    await press(/^Order from .*Begumpet/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled());
  });

  it('splits off what cannot be delivered into an order to pick up', async () => {
    await openCart(
      {
        [QUOTE]: ({ body }) => {
          const { items, fulfilment } = body as { items: object[]; fulfilment: string };
          if (fulfilment === 'pickup') {
            return { body: quote({ itemsPaise: 72_000, deliveryFeePaise: 0, totalPaise: 72_000 }) };
          }
          const problem = { code: 'PICKUP_ONLY_ITEMS' as const, medicineIds: ['M-2'] };
          return { body: items.length === 2 ? quote({ problems: [problem] }) : quote() };
        },
        [ORDERS]: { body: { orders: [order(), order({ orderId: 'O-2', fulfilment: 'pickup' })] } },
      },
      {
        items: [
          { medicine: medicine(), quantity: 2 },
          { medicine: INSULIN, quantity: 1 },
        ],
        prescriptionIds: ['P-1'],
      },
    );
    await see('These medicines cannot be delivered: Insulin Glargine Pen.');
    await press('Deliver the rest, and pick these up');
    await see('Picked up by you');
    await see('These are two orders, and each is paid on its own.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled());
    await press('Place order');
    await waitFor(() => expect(screen).toHavePathname('/orders'));
    const [sent] = server
      .to('/v1/pharmacy/orders')
      .filter(({ method }) => method === 'POST')
      .map(({ body }) => body as { id: string; pickupOrderId: string; items: object[] });
    expect(sent!.items).toHaveLength(2);
    expect(sent!.pickupOrderId).not.toBe(sent!.id);
  });

  it('needs a prescription for some medicines, and sends a photo of one', async () => {
    // The phone's own form takes a file as an object, which the one of Node does not.
    const form: Record<string, unknown> = {};
    globalThis.FormData = class {
      append(name: string, value: unknown) {
        form[name] = value;
      }
    } as unknown as typeof FormData;
    await openCart({
      [QUOTE]: { body: quote({ prescriptionRequired: true }) },
      'POST /v1/pharmacy/prescription-uploads': [
        'offline',
        () => ({ status: 201, body: { id: form.id } }),
      ],
      [ORDERS]: 'offline',
    });
    await see('Add a prescription to continue.');
    expect(await button('Place order')).toBeDisabled();
    await press('Add: Photo or PDF of another prescription');
    await press('Choose a photo');
    await see(/could not reach the hospital/);
    const firstId = form.id;
    await press('Try again');
    await see('Your prescription 1 has been sent.');
    expect(form.id).toBe(firstId);
    expect(files.size).toBe(0);
    await press('Place order');
    await waitFor(() =>
      expect(bodies('/v1/pharmacy/orders')).toEqual([
        expect.objectContaining({ uploadIds: [firstId] }),
      ]),
    );
  });

  it('takes a prescription of the hospital', async () => {
    const prescription = {
      prescriptionId: 'P-1',
      issuedAt: DAY,
      doctor: null,
      branch: null,
      medicineNames: ['Insulin'],
      canOrder: true,
    };
    await openCart({
      [QUOTE]: { body: quote({ prescriptionRequired: true }) },
      'GET /v1/prescriptions': { body: [prescription] },
    });
    await press(/^Prescription · 18 Dec 2026/, 'checkbox');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled());
  });

  it('keeps nothing once the patient has signed out', async () => {
    await openCart({ [QUOTE]: { body: quote() } });
    await see('₹360');
    await act(async () => useSessionStore.setState({ status: 'signedOut', session: null }));
    expect(useCartStore.getState().carts).toEqual({});
  });
});

describe('an order', () => {
  const CANCEL = 'POST /v1/pharmacy/orders/O-1/cancel';

  it('shows how far it is', async () => {
    await open('/order?id=O-1', { [ORDER]: { body: order({ status: 'verified' }) } });
    expect(await screen.findByLabelText('Checked by a pharmacist: done')).toBeOnTheScreen();
    expect(await screen.findByLabelText('Out for delivery: not yet')).toBeOnTheScreen();
    await see('12 Lake Road · 500016');
  });

  it('shows the pickup code, and what to bring', async () => {
    await open('/order?id=O-1', {
      [ORDER]: {
        body: order({
          status: 'ready-for-pickup',
          fulfilment: 'pickup',
          delivery: null,
          pickupCode: '4821',
          needsOriginalPrescription: true,
          canCancel: false,
        }),
      },
    });
    await see('4 8 2 1');
    await see(/^Bring the original prescription/);
    await see(/has been packed, so it can no longer be cancelled/);
    expect(await button(/Call/)).toBeOnTheScreen();
  });

  it('is cancelled only after a second question', async () => {
    const cancelled = order({ status: 'cancelled', cancelReason: 'patient', canCancel: false });
    await open('/order?id=O-1', {
      [ORDER]: [{ body: order() }, { body: cancelled }],
      [CANCEL]: { body: cancelled },
    });
    await press('Cancel order');
    await see(/Everything you paid goes back to you/);
    expect(server.to('/v1/pharmacy/orders/O-1/cancel')).toEqual([]);
    await press('Yes, cancel the order');
    await see(/^You cancelled this order/);
  });

  it('says why it cannot be cancelled when it was packed meanwhile', async () => {
    await open('/order?id=O-1', {
      [ORDER]: [{ body: order() }, { body: order({ status: 'packed', canCancel: false }) }],
      [CANCEL]: {
        status: 409,
        body: { code: 'ORDER_PACKED', message: 'packed', pharmacyPhone: '+914000000150' },
      },
    });
    await press('Cancel order');
    await press('Yes, cancel the order');
    await see(/has been packed, so it can no longer be cancelled in the app\. Please call/);
    expect(await button(/Call/)).toBeOnTheScreen();
  });

  it('on hold, shows the reason and continues without the rejected medicines', async () => {
    const held = order({
      status: 'on-hold',
      message: 'The photo is not readable.',
      answerBy: '2026-12-21T09:00:00+05:30',
      canResume: true,
      items: [item(), item({ medicineId: 'M-2', name: 'Insulin', status: 'rejected' })],
    });
    await open('/order?id=O-1', {
      [ORDER]: [{ body: held }, { body: order() }],
      'POST /v1/pharmacy/orders/O-1/resume': { body: order() },
    });
    await see('Message from the pharmacy: The photo is not readable.');
    await see(/Please decide before .*21 Dec/);
    await see(/Not covered by the prescription/);
    await press('Continue without these medicines');
    await see(/The pharmacy has your order/);
  });

  describe('with a substitute', () => {
    const SUBSTITUTE = '/v1/pharmacy/orders/O-1/substitutes/S-1';
    const offer = (changes: object = {}) =>
      order({
        items: [
          item({
            substitute: {
              substitutionId: 'S-1',
              name: 'Dolo 650',
              packSize: '15 tablets',
              unitPricePaise: 3_700,
              differencePaise: 1_000,
              status: 'proposed',
              answerBy: '2026-12-21T09:00:00+05:30',
              ...changes,
            },
          }),
        ],
      });

    it('asks first, then has the difference paid', async () => {
      const approved = {
        ...offer({ status: 'awaiting-payment' }),
        duePaise: 1_000,
        answerBy: '2026-12-21T09:00:00+05:30',
      };
      await open('/order?id=O-1', {
        [ORDER]: [{ body: offer() }, { body: approved }],
        [`POST ${SUBSTITUTE}`]: { body: approved },
        'POST /v1/payments': 'offline',
      });
      await see('Paracetamol 650 mg Tablet is out of stock.');
      await see('Dolo 650');
      await see(/It costs ₹10 more/);
      await press('Approve this medicine');
      await see(/Please pay the difference/);
      expect(bodies(SUBSTITUTE)).toEqual([{ approve: true }]);
      await press('Pay ₹10');
      await waitFor(() =>
        expect(bodies('/v1/payments')).toEqual([{ purpose: 'PHARMACY_ORDER', targetId: 'O-1' }]),
      );
    });

    it('can be left out', async () => {
      await open('/order?id=O-1', {
        [ORDER]: [{ body: offer({ differencePaise: -500 }) }, { body: order() }],
        [`POST ${SUBSTITUTE}`]: { body: order() },
      });
      await see(/It costs ₹5 less/);
      await press('Leave it out');
      await waitFor(() => expect(bodies(SUBSTITUTE)).toEqual([{ approve: false }]));
      await waitFor(() => expect(screen.queryByText('Dolo 650')).toBeNull());
    });
  });
});

it('puts the medicines of a prescription in the cart', async () => {
  const prescription = {
    prescriptionId: 'P-1',
    issuedAt: DAY,
    doctor: null,
    branch: null,
    medicineNames: ['Paracetamol'],
    canOrder: true,
    items: [],
  };
  await open('/prescription?id=P-1', {
    'GET /v1/prescriptions/P-1': { body: prescription },
    'GET /v1/pharmacy/prescriptions/P-1/cart': {
      body: {
        items: [{ medicine: medicine(), quantity: 6, isCalculated: false }],
        leftOut: [{ name: 'Tramadol', reason: 'counter-only' }],
      },
    },
    [QUOTE]: { body: quote() },
  });
  await press('Order from pharmacy');
  await see(/Please check the number/);
  await see(/Tramadol: it is only sold at the counter/);
  expect(screen.getByLabelText('6 packs')).toBeOnTheScreen();
  expect(useCartStore.getState().carts.p?.prescriptionIds).toEqual(['P-1']);
});
