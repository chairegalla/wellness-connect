import { randomUUID } from 'node:crypto';
import {
  cartQuoteSchema,
  medicineSearchResultSchema,
  orderPackedSchema,
  paymentSchema,
  pharmacyListSchema,
  pharmacyOrderListSchema,
  pharmacyOrderSchema,
  placedOrdersSchema,
  prescriptionCartSchema,
  type Cart,
  type NewPharmacyOrder,
  type Payment,
  type PharmacyOrder,
} from '@wellness/contracts';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppConfigService } from '../app-config/app-config.service.js';
import { DAY_MS } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { MockPaymentGatewayAdapter } from '../integrations/mock/mock-payment-gateway.adapter.js';
import type { MockPharmacyAdapter } from '../integrations/mock/mock-pharmacy.adapter.js';
import type { MockPushAdapter } from '../integrations/mock/mock-push.adapter.js';
import { PortError, type DocumentFile } from '../integrations/ports/common.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import {
  PharmacyPort,
  type PharmacyOrder as HisOrder,
} from '../integrations/ports/pharmacy.port.js';
import { PushSender } from '../integrations/ports/push.port.js';
import { CheckoutModule } from '../payments/checkout.module.js';
import { SettlementService } from '../payments/settlement.service.js';
import { TestApi } from '../testing/test-api.js';
import { OrderBalanceService } from './order-balance.service.js';
import { OrderDeskService } from './order-desk.service.js';
import { OrderSyncService } from './order-sync.service.js';
import { OrderTimeoutService } from './order-timeout.service.js';
import { PharmacyModule } from './pharmacy.module.js';
import { PrescriptionUploadService } from './prescription-upload.service.js';
import { JPEG } from '../testing/test-files.js';
import { cleanPhoto } from '../uploads/clean-photo.js';

const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const VENKAT = { mobile: '+919000000002', dateOfBirth: '1983-11-02' };
const HOUR = 60 * 60_000;
const WAIT = { timeout: 15_000, interval: 50 };

// From the mock catalog, with their prices in paise.
const PARACETAMOL = { medicineId: 'MED-001', paise: 3_200 };
const CETIRIZINE = { medicineId: 'MED-002', paise: 2_500 };
const METFORMIN = { medicineId: 'MED-007', paise: 3_500 };
const AZITHROMYCIN = { medicineId: 'MED-013', paise: 11_900 };
const SALBUTAMOL = { medicineId: 'MED-015', paise: 16_500 };
const INSULIN = { medicineId: 'MED-016', paise: 72_000 };
const MORPHINE = { medicineId: 'MED-020', paise: 8_500 };
const METHYLPHENIDATE = { medicineId: 'MED-021', paise: 9_500 };
const DEARER_SALBUTAMOL = { medicineId: 'MED-022', paise: 19_500 };
const CHEAPER_AZITHROMYCIN = { medicineId: 'MED-023', paise: 8_400 };
const FEE = 4_000;

type Person = { accessToken: string; accountId: string; profileId: string };
type Item = { medicineId: string; paise: number };

describe('pharmacy orders', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let pharmacy: MockPharmacyAdapter;
  let gateway: MockPaymentGatewayAdapter;
  let push: MockPushAdapter;
  let files: Map<string, DocumentFile>;
  let hisOrders: Map<string, HisOrder>;
  let stock: Map<string, number>;
  let settlement: SettlementService;
  let desk: OrderDeskService;
  let news: OrderSyncService;
  let timeouts: OrderTimeoutService;
  let balance: OrderBalanceService;
  let lakshmi: Person;
  let venkat: Person;

  beforeAll(async () => {
    api = await TestApi.start([CheckoutModule, PharmacyModule]);
    prisma = api.prisma;
    pharmacy = api.app.get(PharmacyPort);
    gateway = api.app.get(PaymentGateway);
    push = api.app.get(PushSender);
    files = (api.app.get(FileStorage) as unknown as { files: Map<string, DocumentFile> }).files;
    ({ orders: hisOrders, stock } = pharmacy as unknown as {
      orders: Map<string, HisOrder>;
      stock: Map<string, number>;
    });
    settlement = api.app.get(SettlementService);
    desk = api.app.get(OrderDeskService);
    news = api.app.get(OrderSyncService);
    timeouts = api.app.get(OrderTimeoutService);
    balance = api.app.get(OrderBalanceService);
  }, 180_000);

  beforeEach(async () => {
    hisOrders.clear();
    pharmacy.requests.clear();
    await api.reset();
    push.sent.length = 0;
    files.clear();
    lakshmi = await join(LAKSHMI);
    venkat = await join(VENKAT);
  });

  afterEach(() => vi.restoreAllMocks());
  afterAll(() => api?.stop());

  async function join(person: { mobile: string; dateOfBirth: string }): Promise<Person> {
    const { accessToken, accountId, profile } = await api.register(person);
    return { accessToken, accountId, profileId: profile.id };
  }

  const call = (method: 'get' | 'post', path: string, body?: object, person = lakshmi) =>
    api.call(method, path, body, person.accessToken, person.profileId);
  const get = (path: string, person = lakshmi) =>
    call('get', `pharmacy/${path}`, undefined, person);
  const post = (path: string, body?: object, person = lakshmi) =>
    call('post', `pharmacy/${path}`, body, person);

  const packs = (...items: Item[]) => items.map(({ medicineId }) => ({ medicineId, quantity: 1 }));
  const pickup = (...items: Item[]): NewPharmacyOrder => ({
    id: randomUUID(),
    branchId: 'BR-AMP',
    items: packs(...items),
    fulfilment: 'pickup',
    prescriptionIds: ['RX-5001'],
  });
  const delivery = (...items: Item[]): NewPharmacyOrder => ({
    ...pickup(...items),
    fulfilment: 'delivery',
    pincode: '500016',
    deliveryAddress: 'Flat 4, Lal Bungalow, Ameerpet',
  });
  const toCart = ({ branchId, items, fulfilment, pincode }: NewPharmacyOrder): Cart => ({
    branchId,
    items,
    fulfilment,
    ...(pincode && { pincode }),
  });

  async function place(request: NewPharmacyOrder): Promise<PharmacyOrder> {
    const { body } = await post('orders', request).expect(201);
    return placedOrdersSchema.parse(body).orders[0]!;
  }
  const refuse = async (request: object, status = 409) =>
    (await post('orders', request).expect(status)).body;
  const read = async ({ orderId }: { orderId: string }) =>
    pharmacyOrderSchema.parse((await get(`orders/${orderId}`).expect(200)).body);
  const act = async ({ orderId }: PharmacyOrder, step: string, body?: object) =>
    pharmacyOrderSchema.parse((await post(`orders/${orderId}/${step}`, body).expect(200)).body);
  const quoteOf = async (request: NewPharmacyOrder) =>
    cartQuoteSchema.parse((await post('quote', toCart(request)).expect(200)).body);

  async function startPayment({ orderId }: PharmacyOrder): Promise<Payment> {
    const body = { purpose: 'PHARMACY_ORDER', targetId: orderId };
    return paymentSchema.parse((await call('post', 'payments', body).expect(201)).body);
  }
  async function finishPayment({ paymentId, checkout }: Payment) {
    gateway.simulatePayment(checkout!.gatewayOrderId);
    await settlement.check(paymentId);
    await settlement.fulfil(paymentId);
    return prisma.paymentAttempt.findUniqueOrThrow({ where: { id: paymentId } });
  }
  async function pay(order: PharmacyOrder) {
    return finishPayment(await startPayment(order));
  }
  /** An order that is paid and at the pharmacy. */
  async function order(request: NewPharmacyOrder): Promise<PharmacyOrder> {
    const placed = await place(request);
    await pay(placed);
    await desk.advance(placed.orderId);
    return read(placed);
  }
  const rowOf = ({ orderId }: { orderId: string }) =>
    prisma.pharmacyOrder.findUniqueOrThrow({ where: { id: orderId } });
  /** The order at the pharmacy. */
  const hisIdOf = async (placed: PharmacyOrder) => (await rowOf(placed)).hisOrderId!;

  async function pharmacySays(placed: PharmacyOrder, status: HisOrder['status'], text?: string) {
    pharmacy.simulateStatus(await hisIdOf(placed), status, text);
    await news.sync();
    return read(placed);
  }
  async function reject(placed: PharmacyOrder, ...items: Item[]) {
    const ids = items.map(({ medicineId }) => medicineId);
    pharmacy.simulateRejection(await hisIdOf(placed), ids, 'The photo cannot be read');
    await news.sync();
    return read(placed);
  }
  async function propose(placed: PharmacyOrder, item: Item, other: Item, proposedAt = new Date()) {
    const ids = [item.medicineId, other.medicineId] as const;
    pharmacy.simulateProposal(await hisIdOf(placed), ...ids, proposedAt);
    await news.sync();
    return read(placed);
  }
  const substituteOf = (placed: PharmacyOrder) =>
    placed.items.find(({ substitute }) => substitute)!.substitute!;
  const answer = (placed: PharmacyOrder, approve: boolean) =>
    act(placed, `substitutes/${substituteOf(placed).substitutionId}`, { approve });

  /** The refunds that our ledger has, and those that really went out. */
  async function refunds({ orderId }: PharmacyOrder): Promise<number[]> {
    await desk.advance(orderId);
    const rows = await prisma.refund.findMany({
      where: { paymentAttempt: { targetId: orderId } },
      orderBy: { createdAt: 'asc' },
    });
    const { refunds: sent } = gateway as unknown as { refunds: Map<string, object> };
    for (const { idempotencyKey, amountPaise } of rows) {
      expect(sent.get(idempotencyKey)).toMatchObject({ amountPaise });
    }
    return rows.map(({ amountPaise }) => amountPaise);
  }
  const titles = async ({ accountId } = lakshmi) => {
    const category = 'PHARMACY_ORDERS' as const;
    const all = await prisma.notification.findMany({
      where: { accountId, category },
      orderBy: { createdAt: 'asc' },
    });
    return all.map(({ title }) => title);
  };
  const lastNotice = () =>
    prisma.notification.findFirstOrThrow({
      where: { category: 'PHARMACY_ORDERS' },
      orderBy: { createdAt: 'desc' },
    });
  const letTimePass = async ({ orderId }: PharmacyOrder) => {
    const past = new Date(Date.now() - HOUR);
    await prisma.pharmacyOrder.updateMany({
      where: { id: orderId, answerBy: { not: null } },
      data: { answerBy: past },
    });
    await prisma.pharmacySubstitution.updateMany({ where: { orderId }, data: { answerBy: past } });
  };

  async function upload(person = lakshmi, id = randomUUID(), file = JPEG) {
    const { accessToken, profileId } = person;
    const path = 'pharmacy/prescription-uploads';
    const sending = api.call('post', path, undefined, accessToken, profileId);
    const response = await sending.field('id', id).attach('file', file, 'mine.jpg');
    return { id, response };
  }

  describe('the catalog', () => {
    const search = async (text: string, branchId = 'BR-AMP') =>
      medicineSearchResultSchema.parse(
        (await post('medicines/search', { text, branchId }).expect(200)).body,
      );

    it('finds medicines by name with price, stock and whether they need a prescription', async () => {
      const [found, ...others] = await search('PARACETAMOL');

      expect(others).toEqual([]);
      expect(found).toEqual({
        medicineId: 'MED-001',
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
      });
      await expect(search('zzz')).resolves.toEqual([]);
    });

    it('says what is out of stock, and what cannot be delivered or ordered', async () => {
      expect((await search('salbutamol', 'BR-BEG')).map(({ inStock }) => inStock)).toEqual([
        false,
        true,
      ]);
      await expect(search('morphine')).resolves.toMatchObject([{ availability: 'counter-only' }]);
      await expect(search('methylphenidate')).resolves.toMatchObject([
        { availability: 'pickup-only', pickupOnlyReason: 'schedule-x' },
      ]);
      // Only some branches can keep it cold on the way.
      await expect(search('insulin')).resolves.toMatchObject([
        { availability: 'delivery-and-pickup' },
      ]);
      await expect(search('insulin', 'BR-NZB')).resolves.toMatchObject([
        { availability: 'pickup-only', pickupOnlyReason: 'cold-storage' },
      ]);
    });

    it('needs a text and a branch that there is', async () => {
      await post('medicines/search', { text: ' ', branchId: 'BR-AMP' }).expect(400);
      const { body } = await post('medicines/search', { text: 'abc', branchId: 'X' }).expect(400);
      expect(body.code).toBe('BRANCH_NOT_FOUND');
    });

    it('fills a cart from a prescription, in the packs for the whole course', async () => {
      const path = 'prescriptions/RX-5001/cart?branchId=BR-AMP';
      const cart = prescriptionCartSchema.parse((await get(path).expect(200)).body);

      // Twice and once a day for 90 days, from packs of 20 and 15.
      expect(
        cart.items.map(({ medicine, quantity, isCalculated }) => [
          medicine.medicineId,
          quantity,
          isCalculated,
        ]),
      ).toEqual([
        ['MED-007', 9, true],
        ['MED-008', 6, true],
      ]);
      expect(cart.leftOut).toEqual([]);

      const other = await get('prescriptions/RX-5002/cart?branchId=BR-AMP').expect(200);
      expect(prescriptionCartSchema.parse(other.body)).toEqual({
        items: [],
        leftOut: [
          { name: 'Paracetamol 650 mg', reason: 'not-refillable' },
          { name: 'Cetirizine 10 mg', reason: 'not-refillable' },
        ],
      });
      const { body } = await get(path, venkat).expect(404);
      expect(body.code).toBe('RECORD_NOT_FOUND');
    });
  });

  describe('placing an order', () => {
    it('prices it here, and sends it to the pharmacy once it is paid', async () => {
      const request = pickup(METFORMIN, PARACETAMOL);
      request.items[0]!.quantity = 3;

      const placed = await place(request);

      expect(placed).toMatchObject({
        orderId: request.id,
        status: 'awaiting-payment',
        branch: { branchId: 'BR-AMP', name: 'Wellness Hospitals - Ameerpet' },
        pharmacyPhone: '+914000000150',
        fulfilment: 'pickup',
        delivery: null,
        deliveryFeePaise: 0,
        totalPaise: 13_700,
        duePaise: 13_700,
        paidPaise: 0,
        canCancel: true,
        prescriptionIds: ['RX-5001'],
      });
      expect(placed.items.map(({ amountPaise }) => amountPaise)).toEqual([10_500, 3_200]);
      await desk.advance(placed.orderId);
      expect(pharmacy.requests.size).toBe(0);

      const payment = await pay(placed);
      expect(payment).toMatchObject({ amountPaise: 13_700, outcome: 'RECORDED' });
      await desk.advance(placed.orderId);

      const { hisPatientId } = await prisma.profile.findUniqueOrThrow({
        where: { id: lakshmi.profileId },
      });
      expect([...pharmacy.requests.values()]).toEqual([
        {
          reference: request.id,
          patientId: hisPatientId,
          branchId: 'BR-AMP',
          items: request.items,
          fulfilment: 'pickup',
          prescriptionIds: ['RX-5001'],
          prescriptionFiles: [],
        },
      ]);
      await expect(read(placed)).resolves.toMatchObject({
        status: 'placed',
        duePaise: 0,
        paidPaise: 13_700,
        answerBy: null,
      });
      await expect(titles()).resolves.toEqual(['Order placed']);
      const receipt = await call('get', `payments/${payment.id}/receipt`).expect(200);
      expect(receipt.headers['content-type']).toBe('application/pdf');
    });

    it('does not take a price from the phone', async () => {
      const request = pickup(PARACETAMOL);
      await refuse({ ...request, totalPaise: 1 }, 400);
      const [item] = request.items;
      await refuse({ ...request, items: [{ ...item, unitPricePaise: 1 }] }, 400);
      const { orderId } = await place(request);
      const body = { purpose: 'PHARMACY_ORDER', targetId: orderId, amountPaise: 1 };
      await call('post', 'payments', body).expect(400);
    });

    it('orders once, however often it is sent', async () => {
      const request = pickup(PARACETAMOL);
      const tries = await Promise.all([1, 2, 3].map(() => post('orders', request)));
      expect(tries.map(({ status }) => status)).toEqual([201, 201, 201]);
      await post('orders', request).expect(201);

      await expect(prisma.pharmacyOrder.count()).resolves.toBe(1);
      await expect(
        prisma.auditLog.count({
          where: { action: 'pharmacy_order.created', entityId: request.id },
        }),
      ).resolves.toBe(1);
      const other = { ...request, prescriptionIds: [] };
      const { body } = await post('orders', other, venkat).expect(409);
      expect(body.code).toBe('ORDER_ID_USED');
    });

    it('reaches the pharmacy once when its answer gets lost', async () => {
      const placed = await place(pickup(PARACETAMOL));
      const send = pharmacy.placeOrder.bind(pharmacy);
      vi.spyOn(pharmacy, 'placeOrder').mockImplementationOnce(async (request) => {
        await send(request);
        throw new PortError('UNAVAILABLE', 'no answer');
      });
      await pay(placed);

      await vi.waitFor(async () => expect((await rowOf(placed)).hisOrderId).not.toBeNull(), WAIT);

      expect(hisOrders.size).toBe(1);
      await expect(refunds(placed)).resolves.toEqual([]);
    });

    it('is cancelled and refunded when the pharmacy refuses it', async () => {
      vi.spyOn(pharmacy, 'placeOrder').mockRejectedValue(new PortError('REJECTED', 'closed'));

      const refused = await order(pickup(PARACETAMOL));

      expect(refused).toMatchObject({ status: 'cancelled', cancelReason: 'pharmacy' });
      await expect(refunds(refused)).resolves.toEqual([3_200]);
      await expect(titles()).resolves.toEqual(['Order placed', 'Order cancelled']);
    });

    it('refuses what is not in stock, not sold in the app or not sold at all', async () => {
      const outOfStock = { ...pickup(SALBUTAMOL, PARACETAMOL), branchId: 'BR-BEG' };
      await expect(refuse(outOfStock)).resolves.toMatchObject({
        code: 'OUT_OF_STOCK',
        medicineIds: ['MED-015'],
      });
      await expect(refuse(pickup(MORPHINE))).resolves.toMatchObject({
        code: 'COUNTER_ONLY_ITEMS',
        medicineIds: ['MED-020'],
      });
      await expect(
        refuse(pickup(PARACETAMOL, { medicineId: 'MED-999', paise: 1 })),
      ).resolves.toMatchObject({ code: 'MEDICINE_NOT_FOUND', medicineIds: ['MED-999'] });
      await expect(prisma.pharmacyOrder.count()).resolves.toBe(0);
    });

    it.each([
      ['no items', { items: [] }],
      ['no packs', { items: [{ medicineId: 'MED-001', quantity: 0 }] }],
      ['half a pack', { items: [{ medicineId: 'MED-001', quantity: 1.5 }] }],
      ['the same medicine twice', { items: packs(PARACETAMOL, PARACETAMOL) }],
      ['a delivery without an address', { fulfilment: 'delivery', pincode: '500016' }],
      ['a delivery without a PIN code', { fulfilment: 'delivery', deliveryAddress: 'Flat 4, B' }],
    ])('refuses %s', async (_what, changes) => {
      const { code } = await refuse({ ...pickup(PARACETAMOL), ...changes }, 400);
      expect(code).toBe('INVALID_REQUEST');
    });

    it('takes no new orders while the pharmacy is turned off', async () => {
      const open = await order(pickup(PARACETAMOL));
      vi.spyOn(api.app.get(AppConfigService), 'isOn').mockReturnValue(false);

      await expect(refuse(pickup(PARACETAMOL))).resolves.toMatchObject({ code: 'PHARMACY_CLOSED' });
      // What is paid for goes on.
      await expect(pharmacySays(open, 'packed')).resolves.toMatchObject({ status: 'packed' });
    });

    it('is given up when it is not paid in time, and late money goes back', async () => {
      const placed = await place(pickup(PARACETAMOL));
      const payment = await startPayment(placed);
      await letTimePass(placed);

      // The bank may still be working on it.
      await timeouts.endOverdue();
      await expect(read(placed)).resolves.toMatchObject({ status: 'awaiting-payment' });
      await settlement.fail(payment.paymentId, 'EXPIRED');
      await timeouts.endOverdue();

      await expect(read(placed)).resolves.toMatchObject({
        status: 'cancelled',
        cancelReason: 'not-paid',
        duePaise: 0,
      });
      const body = { purpose: 'PHARMACY_ORDER', targetId: placed.orderId };
      const refused = await call('post', 'payments', body).expect(409);
      expect(refused.body.code).toBe('ORDER_NOT_PAYABLE');

      const late = await finishPayment(payment);
      expect(late).toMatchObject({ status: 'PAID', outcome: 'REFUNDED' });
      await expect(refunds(placed)).resolves.toEqual([3_200]);
      expect(pharmacy.requests.size).toBe(0);
      await expect(titles()).resolves.toEqual([]);
    });
  });

  describe('prescriptions', () => {
    it('are required for a medicine that needs one', async () => {
      const request = { ...pickup(METFORMIN, PARACETAMOL), prescriptionIds: [] };
      expect((await quoteOf(request)).prescriptionRequired).toBe(true);

      await expect(refuse(request)).resolves.toMatchObject({
        code: 'PRESCRIPTION_REQUIRED',
        medicineIds: ['MED-007'],
      });
      await place({ ...request, items: packs(PARACETAMOL) });
    });

    it("cannot be someone else's", async () => {
      const foreign = { ...pickup(METFORMIN), prescriptionIds: ['RX-5101'] };
      await expect(refuse(foreign, 404)).resolves.toMatchObject({ code: 'RECORD_NOT_FOUND' });
      const { id } = await upload(venkat);
      const request = { ...pickup(METFORMIN), prescriptionIds: [], uploadIds: [id] };
      await expect(refuse(request)).resolves.toMatchObject({ code: 'UPLOAD_NOT_FOUND' });
      await expect(prisma.pharmacyOrder.count()).resolves.toBe(0);
    });

    it('can be a photo, which the pharmacist gets with the order', async () => {
      const { id, response } = await upload();
      expect([response.status, response.body]).toEqual([201, { id }]);
      // Sent again after a lost answer.
      expect((await upload(lakshmi, id)).response.status).toBe(201);
      expect(files.size).toBe(1);
      expect((await upload(venkat, id)).response.body.code).toBe('UPLOAD_ID_USED');
      expect((await upload(lakshmi, randomUUID(), Buffer.from('<html>'))).response.status).toBe(
        415,
      );

      await order({ ...pickup(METFORMIN), prescriptionIds: [], uploadIds: [id] });

      const [request] = pharmacy.requests.values();
      expect(request!.prescriptionFiles).toEqual([
        {
          fileName: 'prescription.jpg',
          contentType: 'image/jpeg',
          data: await cleanPhoto(JPEG, 'image/jpeg'),
        },
      ]);
    });

    it('are deleted after a day when no order has used them', async () => {
      const used = await upload();
      await place({ ...pickup(METFORMIN), prescriptionIds: [], uploadIds: [used.id] });
      const unused = await upload();
      await prisma.prescriptionUpload.updateMany({
        data: { createdAt: new Date(Date.now() - 25 * HOUR) },
      });
      const fresh = await upload();

      await api.app.get(PrescriptionUploadService).deleteUnused();

      const left = await prisma.prescriptionUpload.findMany();
      expect(left.map(({ id }) => id).sort()).toEqual([used.id, fresh.id].sort());
      expect(left.map(({ id }) => id)).not.toContain(unused.id);
      expect(files.size).toBe(2);
    });
  });

  describe('the pharmacist', () => {
    it('moves a pickup order on, and the patient hears of every step', async () => {
      await prisma.deviceToken.create({
        data: { accountId: lakshmi.accountId, deviceId: 'd', token: 'phone', platform: 'ANDROID' },
      });
      const placed = await order(pickup(METFORMIN));

      await expect(pharmacySays(placed, 'verified')).resolves.toMatchObject({ canCancel: true });
      await expect(pharmacySays(placed, 'packed')).resolves.toMatchObject({ canCancel: false });
      const ready = await pharmacySays(placed, 'ready-for-pickup');
      expect(ready.pickupCode).toMatch(/^\d{4}$/);
      const notice = await lastNotice();
      expect(notice).toMatchObject({
        profileId: lakshmi.profileId,
        deepLink: `/order?id=${placed.orderId}`,
      });
      expect(notice.body).toContain('Wellness Hospitals - Ameerpet');
      expect(notice.body).toContain(ready.pickupCode);
      await expect(pharmacySays(placed, 'delivered')).resolves.toMatchObject({
        status: 'delivered',
        pickupCode: null,
      });

      const expected = [
        'Order placed',
        'Order verified',
        'Order packed',
        'Order ready for pickup',
        'Order completed',
      ];
      await expect(titles()).resolves.toEqual(expected);
      await vi.waitFor(() => expect(push.sent.map(({ title }) => title)).toEqual(expected), WAIT);
      // Locked phones show these.
      expect(JSON.stringify(push.sent)).not.toMatch(/metformin/i);
    });

    it('sends out a delivery, and the same news twice is told once', async () => {
      const placed = await order(delivery(AZITHROMYCIN));

      await pharmacySays(placed, 'out-for-delivery');
      await news.sync();

      await expect(titles()).resolves.toEqual(['Order placed', 'Order on its way']);
      const [request] = pharmacy.requests.values();
      expect(request).toMatchObject({
        fulfilment: 'delivery',
        deliveryAddress: 'Flat 4, Lal Bungalow, Ameerpet, 500016',
      });
    });

    it('does not move an order back with old news', async () => {
      const placed = await order(pickup(PARACETAMOL));
      const old = hisOrders.get(await hisIdOf(placed))!;
      const updatedAt = new Date(Date.parse(old.updatedAt) - 1_000).toISOString();
      await pharmacySays(placed, 'packed');

      await news.apply({ ...old, updatedAt });

      await expect(read(placed)).resolves.toMatchObject({ status: 'packed' });
    });

    it('follows the other orders when one of them fails, and tries that one again', async () => {
      const [first, second] = [await order(pickup(PARACETAMOL)), await order(pickup(CETIRIZINE))];
      for (const one of [first, second]) {
        pharmacy.simulateStatus(await hisIdOf(one), 'packed');
      }
      const change = balance.change.bind(balance);
      const failing = vi.spyOn(balance, 'change').mockImplementation((id, step) => {
        if (id === first.orderId) throw new Error('Connection lost');
        return change(id, step);
      });

      await expect(news.sync()).rejects.toThrow('1 pharmacy orders');
      await expect(read(second)).resolves.toMatchObject({ status: 'packed' });
      failing.mockRestore();
      await news.sync();
      await expect(read(first)).resolves.toMatchObject({ status: 'packed' });
    });

    it('rejects a prescription: the order waits, and the rejected items are refunded', async () => {
      const placed = await order(delivery(METFORMIN, AZITHROMYCIN));

      const held = await reject(placed, METFORMIN);

      expect(held).toMatchObject({
        status: 'on-hold',
        message: 'The photo cannot be read',
        totalPaise: AZITHROMYCIN.paise + FEE,
        refundedPaise: METFORMIN.paise,
        duePaise: 0,
        canResume: true,
        canCancel: true,
      });
      expect(held.items.map(({ status, amountPaise }) => [status, amountPaise])).toEqual([
        ['rejected', 0],
        ['active', AZITHROMYCIN.paise],
      ]);
      const hours = (Date.parse(held.answerBy!) - Date.now()) / HOUR;
      expect(Math.round(hours)).toBe(24);
      // News and jobs that come twice.
      await news.sync();
      await Promise.all([1, 2, 3].map(() => balance.change(placed.orderId, async () => null)));
      await expect(refunds(placed)).resolves.toEqual([METFORMIN.paise]);
      await expect(titles()).resolves.toEqual(['Order placed', 'Order on hold']);
      const { body } = await lastNotice();
      expect(body).not.toMatch(/photo|metformin/i);

      await expect(act(placed, 'resume')).resolves.toMatchObject({
        status: 'verified',
        answerBy: null,
        message: null,
      });
      await act(placed, 'resume');
      await expect(refunds(placed)).resolves.toEqual([METFORMIN.paise]);
    });

    it('rejects everything: all is refunded, with the fee, and only cancelling is left', async () => {
      const placed = await order(delivery(AZITHROMYCIN));

      const held = await reject(placed, AZITHROMYCIN);

      expect(held).toMatchObject({ status: 'on-hold', totalPaise: 0, canResume: false });
      await expect(refunds(placed)).resolves.toEqual([AZITHROMYCIN.paise + FEE]);
      const { body } = await post(`orders/${placed.orderId}/resume`).expect(409);
      expect(body.code).toBe('ORDER_NOT_CHANGEABLE');
      await expect(act(placed, 'cancel')).resolves.toMatchObject({ status: 'cancelled' });
      await expect(refunds(placed)).resolves.toEqual([AZITHROMYCIN.paise + FEE]);
    });

    it('cancels an order on hold that the patient does not decide about', async () => {
      const placed = await order(pickup(METFORMIN, PARACETAMOL));
      await reject(placed, METFORMIN);
      await timeouts.endOverdue();
      await expect(read(placed)).resolves.toMatchObject({ status: 'on-hold' });
      await letTimePass(placed);

      await timeouts.endOverdue();
      await timeouts.endOverdue();

      await expect(read(placed)).resolves.toMatchObject({
        status: 'cancelled',
        cancelReason: 'no-answer',
      });
      await expect(refunds(placed)).resolves.toEqual([METFORMIN.paise, PARACETAMOL.paise]);
    });

    it('cancels an order, which refunds it in full', async () => {
      const placed = await order(delivery(AZITHROMYCIN));

      const cancelled = await pharmacySays(placed, 'cancelled', 'We are closed for repairs');

      expect(cancelled).toMatchObject({
        cancelReason: 'pharmacy',
        message: 'We are closed for repairs',
        totalPaise: 0,
      });
      await expect(refunds(placed)).resolves.toEqual([AZITHROMYCIN.paise + FEE]);
    });
  });

  describe('cancelling', () => {
    it('works before it is paid, and refunds a payment that was under way', async () => {
      const placed = await place(pickup(PARACETAMOL));
      const payment = await startPayment(placed);

      await expect(act(placed, 'cancel')).resolves.toMatchObject({
        status: 'cancelled',
        cancelReason: 'patient',
      });

      await expect(finishPayment(payment)).resolves.toMatchObject({ outcome: 'REFUNDED' });
      await expect(refunds(placed)).resolves.toEqual([3_200]);
      expect(pharmacy.requests.size).toBe(0);
    });

    it('works until it is packed, with one full refund, also when it is sent again', async () => {
      const placed = await order(delivery(AZITHROMYCIN));
      await pharmacySays(placed, 'verified');

      const answers = await Promise.all([1, 2].map(() => post(`orders/${placed.orderId}/cancel`)));
      await act(placed, 'cancel');

      expect(answers.map(({ status }) => status)).toEqual([200, 200]);
      expect(hisOrders.get(await hisIdOf(placed))!.status).toBe('cancelled');
      await expect(read(placed)).resolves.toMatchObject({
        status: 'cancelled',
        cancelReason: 'patient',
        refundedPaise: AZITHROMYCIN.paise + FEE,
      });
      await expect(refunds(placed)).resolves.toEqual([AZITHROMYCIN.paise + FEE]);
    });

    it('is refused once it is packed, with the phone number of the pharmacy', async () => {
      const placed = await order(pickup(PARACETAMOL));
      // Packed a moment ago, and we have not heard of it yet.
      pharmacy.simulateStatus(await hisIdOf(placed), 'packed');

      const { body } = await post(`orders/${placed.orderId}/cancel`).expect(409);

      expect(body.code).toBe('ORDER_PACKED');
      expect(orderPackedSchema.parse(body).pharmacyPhone).toBe('+914000000150');
      await expect(read(placed)).resolves.toMatchObject({ status: 'packed', cancelReason: null });
      await expect(refunds(placed)).resolves.toEqual([]);
      await post(`orders/${placed.orderId}/cancel`).expect(409);
    });

    it('agrees with the pharmacy when packing and cancelling meet', async () => {
      for (const isPackedFirst of [true, false]) {
        const placed = await order(pickup(PARACETAMOL));
        const hisId = await hisIdOf(placed);
        const cancel = pharmacy.cancelOrder.bind(pharmacy);
        vi.spyOn(pharmacy, 'cancelOrder').mockImplementationOnce(async (id, reason) => {
          if (isPackedFirst) pharmacy.simulateStatus(hisId, 'packed');
          const answer = await cancel(id, reason);
          // Our own sync sees it before the answer has arrived.
          await news.sync();
          return answer;
        });

        const { status } = await post(`orders/${placed.orderId}/cancel`);

        expect(status).toBe(isPackedFirst ? 409 : 200);
        expect((await read(placed)).status).toBe(isPackedFirst ? 'packed' : 'cancelled');
        await expect(refunds(placed)).resolves.toEqual(isPackedFirst ? [] : [3_200]);
      }
    });

    it('refunds later when the answer of the pharmacy gets lost', async () => {
      const placed = await order(pickup(PARACETAMOL));
      const cancel = pharmacy.cancelOrder.bind(pharmacy);
      vi.spyOn(pharmacy, 'cancelOrder').mockImplementationOnce(async (id, reason) => {
        await cancel(id, reason);
        throw new PortError('UNAVAILABLE', 'no answer');
      });
      await post(`orders/${placed.orderId}/cancel`).expect(503);

      await news.sync();

      await expect(read(placed)).resolves.toMatchObject({
        status: 'cancelled',
        cancelReason: 'patient',
      });
      await expect(refunds(placed)).resolves.toEqual([3_200]);
    });

    it('sends a refund again that the gateway did not answer, and only once', async () => {
      const placed = await order(pickup(PARACETAMOL));
      const createRefund = vi
        .spyOn(gateway, 'createRefund')
        .mockRejectedValue(new PortError('UNAVAILABLE', 'Down'));
      await act(placed, 'cancel');
      await expect(desk.advance(placed.orderId)).rejects.toThrow('Down');
      createRefund.mockRestore();

      await Promise.all([desk.advance(placed.orderId), desk.advance(placed.orderId)]);

      await expect(refunds(placed)).resolves.toEqual([3_200]);
      const { refunds: sent } = gateway as unknown as { refunds: Map<string, unknown> };
      const keys = [...sent.keys()].filter((key) => key.includes(placed.orderId));
      expect(keys).toHaveLength(1);
    });
  });

  describe('home delivery', () => {
    it('shows the terms of each branch, and whether it delivers to a PIN code', async () => {
      const list = async (query: string) =>
        pharmacyListSchema.parse((await get(`branches${query}`).expect(200)).body);

      const branches = await list('?pincode=503001');
      const byId = new Map(branches.map((branch) => [branch.branchId, branch]));
      expect(byId.get('BR-AMP')).toMatchObject({
        name: 'Wellness Hospitals - Ameerpet',
        phone: '+914000000150',
        delivery: {
          feePaise: 4_000,
          freeFromPaise: 50_000,
          minimumPaise: 10_000,
          coversPincode: false,
        },
      });
      expect(byId.get('BR-NZB')!.delivery).toEqual({
        feePaise: 3_000,
        freeFromPaise: null,
        minimumPaise: 0,
        coversPincode: true,
      });
      expect(byId.get('BR-LLN')!.delivery).toBeNull();
      expect((await list('')).find(({ delivery }) => delivery)!.delivery!.coversPincode).toBeNull();
      await get('branches?pincode=12').expect(400);
    });

    it('adds the fee of the branch to the total', async () => {
      const request = delivery(AZITHROMYCIN);

      await expect(quoteOf(request)).resolves.toMatchObject({
        itemsPaise: 11_900,
        deliveryFeePaise: FEE,
        totalPaise: 15_900,
        problems: [],
      });
      const inNizamabad = { ...delivery(PARACETAMOL), branchId: 'BR-NZB', pincode: '503001' };
      await expect(quoteOf(inNizamabad)).resolves.toMatchObject({
        deliveryFeePaise: 3_000,
        problems: [],
      });
      await expect(place(request)).resolves.toMatchObject({
        totalPaise: 15_900,
        duePaise: 15_900,
        delivery: { address: request.deliveryAddress, pincode: '500016' },
      });
    });

    it('is free from the threshold of the branch on', async () => {
      const request = delivery(CETIRIZINE);
      request.items[0]!.quantity = 19;
      await expect(quoteOf(request)).resolves.toMatchObject({ deliveryFeePaise: FEE });

      request.items[0]!.quantity = 20;

      await expect(quoteOf(request)).resolves.toMatchObject({
        itemsPaise: 50_000,
        deliveryFeePaise: 0,
        totalPaise: 50_000,
      });
    });

    it('needs the minimum order of the branch, which the fee does not count towards', async () => {
      const request = delivery(METFORMIN, METHYLPHENIDATE);
      request.items = [{ medicineId: METFORMIN.medicineId, quantity: 2 }];
      const problem = { code: 'BELOW_MINIMUM_ORDER', shortfallPaise: 3_000 };

      await expect(quoteOf(request)).resolves.toMatchObject({ problems: [problem] });
      await expect(refuse(request)).resolves.toMatchObject(problem);
      await expect(
        quoteOf({ ...request, fulfilment: 'pickup', pincode: undefined }),
      ).resolves.toMatchObject({ problems: [], deliveryFeePaise: 0 });
      // Another branch asks for more.
      await expect(quoteOf({ ...request, branchId: 'BR-BEG' })).resolves.toMatchObject({
        problems: [{ code: 'BELOW_MINIMUM_ORDER', shortfallPaise: 13_000 }],
      });
    });

    it('offers only pickup for an address that no branch delivers to', async () => {
      const request = { ...delivery(AZITHROMYCIN), pincode: '600001' };
      const problem = { code: 'OUTSIDE_DELIVERY_AREA', branchIds: [] };
      await expect(quoteOf(request)).resolves.toMatchObject({ problems: [problem] });
      await expect(refuse(request)).resolves.toMatchObject(problem);

      // Another branch can deliver there.
      await expect(refuse({ ...request, pincode: '503001' })).resolves.toMatchObject({
        code: 'OUTSIDE_DELIVERY_AREA',
        branchIds: ['BR-NZB'],
      });
      const fromLeelaNagar = { ...delivery(AZITHROMYCIN), branchId: 'BR-LLN' };
      await expect(refuse(fromLeelaNagar)).resolves.toMatchObject({
        code: 'OUTSIDE_DELIVERY_AREA',
        branchIds: expect.arrayContaining(['BR-AMP']),
      });
    });

    it('refuses to deliver what the law or the branch does not allow', async () => {
      const request = delivery(AZITHROMYCIN, METHYLPHENIDATE);
      const problem = { code: 'PICKUP_ONLY_ITEMS', medicineIds: ['MED-021'] };
      const quote = await quoteOf(request);
      expect(quote.problems).toEqual([problem]);
      expect(quote.items[1]!.medicine.pickupOnlyReason).toBe('schedule-x');
      await expect(refuse(request)).resolves.toMatchObject(problem);

      const insulin = { ...delivery(INSULIN), branchId: 'BR-NZB', pincode: '503001' };
      await expect(refuse(insulin)).resolves.toMatchObject({
        code: 'PICKUP_ONLY_ITEMS',
        medicineIds: ['MED-016'],
      });
      const whole = await place({ ...pickup(AZITHROMYCIN, METHYLPHENIDATE) });
      expect(whole.needsOriginalPrescription).toBe(true);
    });

    it('splits an order into a delivery and a pickup, each paid and cancelled alone', async () => {
      const request = { ...delivery(AZITHROMYCIN, METHYLPHENIDATE), pickupOrderId: randomUUID() };

      const send = () => post('orders', request).expect(201);
      const { orders } = placedOrdersSchema.parse((await send()).body);
      const again = placedOrdersSchema.parse((await send()).body);

      expect(again.orders.map(({ orderId }) => orderId)).toEqual([
        request.id,
        request.pickupOrderId,
      ]);
      const [toDeliver, toPickUp] = orders as [PharmacyOrder, PharmacyOrder];
      expect(toDeliver).toMatchObject({
        orderId: request.id,
        fulfilment: 'delivery',
        totalPaise: AZITHROMYCIN.paise + FEE,
        needsOriginalPrescription: false,
      });
      expect(toPickUp).toMatchObject({
        orderId: request.pickupOrderId,
        fulfilment: 'pickup',
        delivery: null,
        totalPaise: METHYLPHENIDATE.paise,
        needsOriginalPrescription: true,
      });
      await pay(toDeliver);
      await act(toPickUp, 'cancel');
      await expect(read(toDeliver)).resolves.toMatchObject({ status: 'placed' });
      await expect(refunds(toDeliver)).resolves.toEqual([]);
    });

    it('splits only what needs it, and the rest has to reach the minimum', async () => {
      const split = (...items: Item[]) => ({ ...delivery(...items), pickupOrderId: randomUUID() });

      const nothing = await post('orders', split(AZITHROMYCIN)).expect(201);
      expect(nothing.body.orders).toMatchObject([{ fulfilment: 'delivery' }]);
      const all = await post('orders', split(METHYLPHENIDATE)).expect(201);
      expect(all.body.orders).toMatchObject([{ fulfilment: 'pickup', deliveryFeePaise: 0 }]);
      await expect(refuse(split(PARACETAMOL, METHYLPHENIDATE))).resolves.toMatchObject({
        code: 'BELOW_MINIMUM_ORDER',
        shortfallPaise: 10_000 - PARACETAMOL.paise,
      });
      await expect(prisma.pharmacyOrder.count()).resolves.toBe(2);
    });
  });

  describe('a substitute for an item that is out of stock', () => {
    it('is offered to the patient, who has 24 hours', async () => {
      const placed = await propose(await order(pickup(SALBUTAMOL)), SALBUTAMOL, DEARER_SALBUTAMOL);

      const substitute = substituteOf(placed);
      expect(substitute).toMatchObject({
        name: 'Salbutamol Inhaler Easybreathe',
        unitPricePaise: 19_500,
        differencePaise: 3_000,
        status: 'proposed',
      });
      expect(Math.round((Date.parse(substitute.answerBy) - Date.now()) / HOUR)).toBe(24);
      expect(placed).toMatchObject({ totalPaise: SALBUTAMOL.paise, duePaise: 0 });
      await news.sync();
      await expect(titles()).resolves.toEqual([
        'Order placed',
        'The pharmacy suggests a substitute',
      ]);
      expect((await lastNotice()).body).not.toMatch(/salbutamol/i);
    });

    it('that is cheaper is used at once, and the difference is refunded once', async () => {
      const request = pickup(AZITHROMYCIN);
      request.items[0]!.quantity = 2;
      const placed = await propose(await order(request), AZITHROMYCIN, CHEAPER_AZITHROMYCIN);
      const difference = 2 * (AZITHROMYCIN.paise - CHEAPER_AZITHROMYCIN.paise);

      const approved = await answer(placed, true);
      await answer(placed, true);

      expect(approved).toMatchObject({
        totalPaise: 2 * CHEAPER_AZITHROMYCIN.paise,
        refundedPaise: difference,
        items: [{ status: 'active', substitute: { status: 'accepted' } }],
      });
      await expect(refunds(placed)).resolves.toEqual([difference]);
      const [line] = hisOrders.get(await hisIdOf(placed))!.items;
      expect(line!.substitution!.status).toBe('approved');

      // Cancelled after all: the rest goes back too, and no more than that.
      await act(placed, 'cancel');
      await expect(refunds(placed)).resolves.toEqual([difference, 2 * CHEAPER_AZITHROMYCIN.paise]);
    });

    it('that is dearer is used once the difference is paid', async () => {
      const placed = await propose(
        await order(pickup(SALBUTAMOL, PARACETAMOL)),
        SALBUTAMOL,
        DEARER_SALBUTAMOL,
      );

      const approved = await answer(placed, true);

      expect(approved).toMatchObject({
        duePaise: 3_000,
        totalPaise: SALBUTAMOL.paise + PARACETAMOL.paise,
      });
      expect(substituteOf(approved).status).toBe('awaiting-payment');
      await desk.advance(placed.orderId);
      const lineAtPharmacy = async () =>
        hisOrders.get(await hisIdOf(placed))!.items[0]!.substitution!.status;
      await expect(lineAtPharmacy()).resolves.toBe('proposed');

      const payment = await pay(placed);
      expect(payment).toMatchObject({ amountPaise: 3_000, outcome: 'RECORDED' });

      const paid = await read(placed);
      expect(paid).toMatchObject({
        duePaise: 0,
        paidPaise: DEARER_SALBUTAMOL.paise + PARACETAMOL.paise,
        totalPaise: DEARER_SALBUTAMOL.paise + PARACETAMOL.paise,
      });
      expect(substituteOf(paid).status).toBe('accepted');
      await expect(refunds(placed)).resolves.toEqual([]);
      await expect(lineAtPharmacy()).resolves.toBe('approved');
      const body = { purpose: 'PHARMACY_ORDER', targetId: placed.orderId };
      expect((await call('post', 'payments', body).expect(409)).body.code).toBe('NOTHING_DUE');
    });

    it('that is declined takes the item out and refunds it', async () => {
      const placed = await propose(
        await order(delivery(SALBUTAMOL, AZITHROMYCIN)),
        SALBUTAMOL,
        DEARER_SALBUTAMOL,
      );

      const declined = await answer(placed, false);
      await answer(placed, false);

      expect(declined).toMatchObject({
        status: 'placed',
        // The fee stays, although the rest would not have been delivered for less.
        totalPaise: AZITHROMYCIN.paise + FEE,
        items: [{ status: 'removed', substitute: { status: 'declined' } }, { status: 'active' }],
      });
      await expect(refunds(placed)).resolves.toEqual([SALBUTAMOL.paise]);
      expect(hisOrders.get(await hisIdOf(placed))!.items[0]!.status).toBe('removed');
      const { substitutionId } = substituteOf(placed);
      const path = `orders/${placed.orderId}/substitutes`;
      const late = await post(`${path}/${substitutionId}`, { approve: true }).expect(409);
      expect(late.body.code).toBe('SUBSTITUTE_CLOSED');
      const unknown = await post(`${path}/${randomUUID()}`, { approve: true }).expect(404);
      expect(unknown.body.code).toBe('SUBSTITUTE_NOT_FOUND');
      // The patient knows: they said so themselves.
      await expect(titles()).resolves.not.toContain('Your order has changed');
    });

    it('that is declined for the only item cancels the order', async () => {
      const placed = await propose(
        await order(delivery(SALBUTAMOL)),
        SALBUTAMOL,
        DEARER_SALBUTAMOL,
      );
      await answer(placed, false);

      await expect(refunds(placed)).resolves.toEqual([SALBUTAMOL.paise + FEE]);

      await expect(read(placed)).resolves.toMatchObject({
        status: 'cancelled',
        cancelReason: 'nothing-left',
      });
    });

    it('that is not answered within 24 hours counts as declined', async () => {
      const placed = await order(pickup(SALBUTAMOL, PARACETAMOL));
      const at = (hours: number) => new Date(Date.now() - hours * HOUR);
      await propose(placed, SALBUTAMOL, DEARER_SALBUTAMOL, at(23));
      await timeouts.endOverdue();
      expect(substituteOf(await read(placed)).status).toBe('proposed');

      const offered = await propose(placed, SALBUTAMOL, DEARER_SALBUTAMOL, at(24));
      const { substitutionId } = substituteOf(offered);
      const path = `orders/${placed.orderId}/substitutes/${substitutionId}`;
      const late = await post(path, { approve: true }).expect(409);
      expect(late.body.code).toBe('SUBSTITUTE_CLOSED');
      await Promise.all([timeouts.endOverdue(), timeouts.endOverdue()]);

      await expect(read(placed)).resolves.toMatchObject({
        totalPaise: PARACETAMOL.paise,
        items: [{ status: 'removed', substitute: { status: 'declined' } }, { status: 'active' }],
      });
      await expect(refunds(placed)).resolves.toEqual([SALBUTAMOL.paise]);
      await expect(lastNotice()).resolves.toMatchObject({ title: 'Your order has changed' });
      expect(hisOrders.get(await hisIdOf(placed))!.items[0]!.status).toBe('removed');
    });

    it('that is approved but not paid in time counts as declined, and late money goes back', async () => {
      const placed = await propose(
        await order(pickup(SALBUTAMOL, PARACETAMOL)),
        SALBUTAMOL,
        DEARER_SALBUTAMOL,
      );
      await answer(placed, true);
      const payment = await startPayment(placed);
      await letTimePass(placed);
      await timeouts.endOverdue();
      expect(substituteOf(await read(placed)).status).toBe('awaiting-payment');
      await settlement.fail(payment.paymentId, 'EXPIRED');

      await timeouts.endOverdue();

      expect(substituteOf(await read(placed)).status).toBe('declined');
      await expect(finishPayment(payment)).resolves.toMatchObject({ outcome: 'REFUNDED' });
      const sent = await refunds(placed);
      expect(sent.reduce((sum, paise) => sum + paise, 0)).toBe(SALBUTAMOL.paise + 3_000);
      await expect(read(placed)).resolves.toMatchObject({ totalPaise: PARACETAMOL.paise });
    });

    it('can be declined after all while it is not paid', async () => {
      const placed = await propose(
        await order(pickup(SALBUTAMOL, PARACETAMOL)),
        SALBUTAMOL,
        DEARER_SALBUTAMOL,
      );
      await answer(placed, true);

      await expect(answer(placed, false)).resolves.toMatchObject({ duePaise: 0 });

      await expect(refunds(placed)).resolves.toEqual([SALBUTAMOL.paise]);
    });

    it('is told to the pharmacy again when it did not answer', async () => {
      const placed = await propose(
        await order(pickup(AZITHROMYCIN)),
        AZITHROMYCIN,
        CHEAPER_AZITHROMYCIN,
      );
      const down = vi
        .spyOn(pharmacy, 'answerSubstitution')
        .mockRejectedValue(new PortError('UNAVAILABLE', 'Down'));
      await answer(placed, true);
      await expect(desk.advance(placed.orderId)).rejects.toThrow('Down');
      // Older news from the pharmacy does not undo the answer.
      await news.sync();
      expect(substituteOf(await read(placed)).status).toBe('accepted');
      down.mockRestore();

      await desk.advance(placed.orderId);

      const [line] = hisOrders.get(await hisIdOf(placed))!.items;
      expect(line!.substitution!.status).toBe('approved');
    });

    it('of another composition or strength never reaches the patient', async () => {
      const placed = await order(pickup(AZITHROMYCIN));
      await propose(placed, AZITHROMYCIN, SALBUTAMOL);

      expect((await read(placed)).items[0]!.substitute).toBeNull();
      await expect(titles()).resolves.toEqual(['Order placed']);
    });

    it('leaves the item out when the pharmacy has none', async () => {
      const placed = await order(pickup(SALBUTAMOL, PARACETAMOL));
      const hisId = await hisIdOf(placed);
      const atPharmacy = hisOrders.get(hisId)!;
      hisOrders.set(hisId, {
        ...atPharmacy,
        items: [{ ...atPharmacy.items[0]!, status: 'removed' }, atPharmacy.items[1]!],
        updatedAt: new Date().toISOString(),
      });

      await news.sync();

      await expect(refunds(placed)).resolves.toEqual([SALBUTAMOL.paise]);
      await expect(titles()).resolves.toEqual(['Order placed', 'Your order has changed']);
    });
  });

  describe('the list of orders', () => {
    it('has the open ones apart, newest first, for every linked account', async () => {
      const first = await order(pickup(PARACETAMOL));
      const second = await place(pickup(CETIRIZINE));
      const done = await order(pickup(PARACETAMOL));
      await pharmacySays(done, 'delivered');
      const link = { accountId: venkat.accountId, profileId: lakshmi.profileId };
      await prisma.profileLink.create({ data: { ...link, relationship: 'SPOUSE' } });

      const spouse = { ...venkat, profileId: lakshmi.profileId };
      const { body } = await get('orders', spouse).expect(200);

      const { open, past } = pharmacyOrderListSchema.parse(body);
      expect(open.map(({ orderId }) => orderId)).toEqual([second.orderId, first.orderId]);
      expect(past.map(({ orderId }) => orderId)).toEqual([done.orderId]);
      await expect(
        prisma.auditLog.count({
          where: { action: 'pharmacy_order.listed', actorId: venkat.accountId },
        }),
      ).resolves.toBe(1);
    });

    it("answers for someone else's order as for one that does not exist", async () => {
      const { orderId } = await place(pickup(PARACETAMOL));

      for (const id of [orderId, randomUUID(), 'x']) {
        for (const [method, path] of [
          ['get', `orders/${id}`],
          ['post', `orders/${id}/cancel`],
          ['post', `orders/${id}/resume`],
        ] as const) {
          const { body } = await call(method, `pharmacy/${path}`, undefined, venkat).expect(404);
          expect(body.code).toBe('ORDER_NOT_FOUND');
        }
        const payment = { purpose: 'PHARMACY_ORDER', targetId: id };
        const { body } = await call('post', 'payments', payment, venkat).expect(404);
        expect(body.code).toBe('ORDER_NOT_FOUND');
      }
      await get('orders', { ...venkat, profileId: lakshmi.profileId }).expect(403);
      await api.call('get', 'pharmacy/orders').expect(401);
    });
  });

  it('starts what was missed', async () => {
    const placed = await place(pickup(PARACETAMOL));
    const down = vi
      .spyOn(pharmacy, 'placeOrder')
      .mockRejectedValue(new PortError('REJECTED', 'never asked'));
    const advance = vi.spyOn(desk, 'advance').mockResolvedValue(undefined);
    await pay(placed);
    await vi.waitFor(() => expect(advance).toHaveBeenCalled(), WAIT);
    down.mockRestore();
    advance.mockRestore();
    await expect(rowOf(placed)).resolves.toMatchObject({ status: 'PLACED', hisOrderId: null });
    await prisma.$executeRaw`
      UPDATE "pharmacy_orders" SET "updated_at" = ${new Date(Date.now() - DAY_MS)}`;

    await vi.waitFor(async () => {
      await desk.sweep();
      expect((await rowOf(placed)).hisOrderId).not.toBeNull();
    }, WAIT);
    expect(stock.size).toBeGreaterThan(0);
  });
});
