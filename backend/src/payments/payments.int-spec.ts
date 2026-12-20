import { createHmac, randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import {
  billDetailsSchema,
  billListSchema,
  bookingSchema,
  paymentInProgressSchema,
  paymentListSchema,
  paymentSchema,
  type NewPayment,
  type Payment,
} from '@wellness/contracts';
import type { Queue } from 'bullmq';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangeService } from '../appointments/change.service.js';
import { HoldService } from '../appointments/hold.service.js';
import { DAY_MS } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import {
  MOCK_WEBHOOK_SECRET,
  type MockPaymentGatewayAdapter,
} from '../integrations/mock/mock-payment-gateway.adapter.js';
import { BillingPort, type Bill } from '../integrations/ports/billing.port.js';
import { PortError } from '../integrations/ports/common.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import {
  SchedulingPort,
  type ConsultationMode,
  type HisAppointment,
} from '../integrations/ports/scheduling.port.js';
import { pdfText } from '../testing/pdf-text.js';
import { TestApi } from '../testing/test-api.js';
import { CheckoutModule } from './checkout.module.js';
import { PAYMENT_QUEUE } from './payment-jobs.js';
import { RefundStatusService } from './refund-status.service.js';
import { SettlementService } from './settlement.service.js';

const ASHA = { mobile: '+919555500001', dateOfBirth: '1990-01-15' };
const RAVI = { mobile: '+919555500002', dateOfBirth: '1985-06-20' };
const HOUR = 60 * 60_000;
// Longer than the first retry of a failed job, which comes after 5 seconds.
const WAIT = { timeout: 15_000, interval: 50 };

type Person = {
  accessToken: string;
  accountId: string;
  profileId: string;
  hisPatientId: string;
};
type Webhook = { rawBody: string; signature: string };

describe('bills and payments', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let billing: BillingPort;
  let gateway: MockPaymentGatewayAdapter;
  let scheduling: SchedulingPort;
  let settlement: SettlementService;
  let queue: Queue;
  let asha: Person;
  let ravi: Person;
  const usedSlots = new Set<string>();

  beforeAll(async () => {
    api = await TestApi.start([CheckoutModule]);
    prisma = api.prisma;
    billing = api.app.get(BillingPort);
    gateway = api.app.get(PaymentGateway);
    scheduling = api.app.get(SchedulingPort);
    settlement = api.app.get(SettlementService);
    queue = api.app.get(getQueueToken(PAYMENT_QUEUE));
  }, 180_000);

  beforeEach(async () => {
    await api.reset();
    asha = await join(ASHA);
    ravi = await join(RAVI);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // The mock hospital keeps these, and registering again finds the same patients.
    const { appointments } = scheduling as unknown as {
      appointments: Map<string, HisAppointment>;
    };
    for (const records of [hospitalBills(), appointments]) {
      for (const [id, { patientId }] of records) {
        if ([asha, ravi].some(({ hisPatientId }) => hisPatientId === patientId)) records.delete(id);
      }
    }
  });

  afterAll(() => api?.stop());

  async function join(person: { mobile: string; dateOfBirth: string }): Promise<Person> {
    const { accessToken, accountId, profile } = await api.register(person);
    const { hisPatientId } = await prisma.profile.findUniqueOrThrow({ where: { id: profile.id } });
    return { accessToken, accountId, profileId: profile.id, hisPatientId };
  }

  const hospitalBills = () => (billing as unknown as { bills: Map<string, Bill> }).bills;

  /** Puts a bill of Rs 1,750 straight into the mock hospital system. */
  function addBill({ hisPatientId }: Person, changes: Partial<Bill> = {}): Bill {
    const bill: Bill = {
      billId: `BILL-${randomUUID()}`,
      patientId: hisPatientId,
      branchId: 'BR-AMP',
      gstin: '36AAACW1234F1Z5',
      kind: 'lab',
      issuedAt: new Date(Date.now() - DAY_MS).toISOString(),
      lines: [
        { description: 'Complete Blood Count', amountPaise: 75_000, gstPaise: 0 },
        { description: 'Lipid Profile', amountPaise: 100_000, gstPaise: 0 },
      ],
      totalPaise: 175_000,
      insuranceCoveredPaise: 0,
      paidPaise: 0,
      balancePaise: 175_000,
      status: 'open',
      ...changes,
    };
    hospitalBills().set(bill.billId, bill);
    return bill;
  }

  const call = (person: Person, method: 'get' | 'post', path: string, body?: object) =>
    api.call(method, path, body, person.accessToken, person.profileId);
  const start = (person: Person, body: NewPayment) => call(person, 'post', 'payments', body);
  const payBill = (person: Person, { billId }: Bill) =>
    start(person, { purpose: 'BILL', targetId: billId });

  async function open(person: Person, bill: Bill): Promise<Payment> {
    return paymentSchema.parse((await payBill(person, bill).expect(201)).body);
  }
  async function read(person: Person, paymentId: string): Promise<Payment> {
    const answer = await call(person, 'get', `payments/${paymentId}`).expect(200);
    return paymentSchema.parse(answer.body);
  }
  async function readBill(person: Person, { billId }: Bill) {
    return billDetailsSchema.parse((await call(person, 'get', `bills/${billId}`).expect(200)).body);
  }
  const rowOf = (id: string) => prisma.paymentAttempt.findUniqueOrThrow({ where: { id } });
  const orderOf = ({ checkout }: Payment) => checkout!.gatewayOrderId;

  const send = ({ rawBody, signature }: Webhook) =>
    request(api.app.getHttpServer())
      .post('/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .set(gateway.signatureHeader, signature)
      .send(rawBody);

  /** Pays at the mock gateway, which then sends its webhook. */
  async function pay(payment: Payment, outcome?: { status: 'captured' | 'failed' }) {
    const result = gateway.simulatePayment(orderOf(payment), outcome);
    await send(result).expect(204);
    return result;
  }
  const settled = (id: string, outcome: string) =>
    vi.waitFor(async () => expect((await rowOf(id)).outcome).toBe(outcome), WAIT);

  describe('the list of bills', () => {
    it('shows outstanding and paid ones with their charges, newest first', async () => {
      const older = addBill(asha, {
        insuranceCoveredPaise: 100_000,
        paidPaise: 25_000,
        balancePaise: 50_000,
        status: 'part-paid',
      });
      const newer = addBill(asha, { issuedAt: new Date().toISOString(), branchId: 'BR-BEG' });
      const paid = addBill(asha, { paidPaise: 175_000, balancePaise: 0, status: 'paid' });
      addBill(asha, { status: 'cancelled' });
      addBill(ravi);

      const list = billListSchema.parse((await call(asha, 'get', 'bills').expect(200)).body);

      expect(list.outstanding.map(({ billId }) => billId)).toEqual([newer.billId, older.billId]);
      expect(list.outstanding[0]!.branch!.name).toBe('Wellness Hospitals - Begumpet');
      expect(list.outstanding[1]).toMatchObject({
        status: 'part-paid',
        totalPaise: 175_000,
        insuranceCoveredPaise: 100_000,
        paidPaise: 25_000,
        duePaise: 50_000,
        paymentInProgressId: null,
        lines: [
          { description: 'Complete Blood Count', amountPaise: 75_000, gstPaise: 0 },
          { description: 'Lipid Profile', amountPaise: 100_000, gstPaise: 0 },
        ],
      });
      expect(list.paid).toEqual([expect.objectContaining({ billId: paid.billId, status: 'paid' })]);
    });

    it('counts a bill that the insurer covers in full as paid', async () => {
      addBill(asha, { insuranceCoveredPaise: 180_000, balancePaise: -5_000 });

      const { paid } = billListSchema.parse((await call(asha, 'get', 'bills').expect(200)).body);

      expect(paid).toEqual([expect.objectContaining({ duePaise: 0, status: 'paid' })]);
    });

    it("answers for someone else's bill as for one that does not exist", async () => {
      const bill = addBill(ravi);

      const other = await call(asha, 'get', `bills/${bill.billId}`).expect(404);
      const unknown = await call(asha, 'get', 'bills/BILL-0').expect(404);
      const payOther = await payBill(asha, bill).expect(404);

      expect(other.body).toEqual(unknown.body);
      expect(payOther.body).toEqual(unknown.body);
      expect(unknown.body.code).toBe('BILL_NOT_FOUND');
      await call({ ...asha, profileId: ravi.profileId }, 'get', 'bills').expect(403);
      await api.call('get', 'bills').expect(401);
    });
  });

  describe('paying a bill', () => {
    it('is paid only once the gateway has confirmed it, with a receipt', async () => {
      const bill = addBill(asha);

      const payment = await open(asha, bill);

      expect(payment).toMatchObject({
        purpose: 'BILL',
        targetId: bill.billId,
        status: 'processing',
        amountPaise: 175_000,
        outcome: null,
        document: null,
        checkout: { key: 'mock-checkout-key' },
      });
      expect(await readBill(asha, bill)).toMatchObject({
        status: 'open',
        paymentInProgressId: payment.paymentId,
      });

      const { payment: atGateway } = await pay(payment);
      await settled(payment.paymentId, 'RECORDED');

      const paid = await read(asha, payment.paymentId);
      expect(paid).toMatchObject({
        status: 'paid',
        outcome: 'recorded',
        method: 'upi',
        document: 'receipt',
        refund: null,
        checkout: null,
      });
      expect(Date.parse(paid.paidAt!)).toBe(Date.parse(atGateway.paidAt!));
      expect(await readBill(asha, bill)).toMatchObject({
        status: 'paid',
        duePaise: 0,
        paymentInProgressId: null,
        payments: [paid],
      });
      const receipt = await call(asha, 'get', `payments/${payment.paymentId}/receipt`).expect(200);
      expect(receipt.headers).toMatchObject({
        'content-type': 'application/pdf',
        'cache-control': 'no-store',
        'content-disposition': `attachment; filename="receipt-${payment.paymentId}.pdf"`,
      });
      const { body } = await payBill(asha, bill).expect(409);
      expect(body.code).toBe('NOTHING_DUE');
    });

    it('audits every step without health information', async () => {
      const payment = await open(asha, addBill(asha));
      await pay(payment);
      await settled(payment.paymentId, 'RECORDED');
      await call(asha, 'get', `payments/${payment.paymentId}/receipt`).expect(200);

      const entries = await prisma.auditLog.findMany({
        where: { entityId: payment.paymentId },
        orderBy: { id: 'asc' },
      });

      expect(entries.map(({ action }) => action)).toEqual([
        'payment.started',
        'payment.paid',
        'payment.recorded',
        'receipt.downloaded',
      ]);
      expect(entries[0]).toMatchObject({ actorId: asha.accountId, profileId: asha.profileId });
      expect(entries.map(({ metadata }) => metadata)).toEqual([
        { amountPaise: 175_000 },
        { amountPaise: 175_000 },
        null,
        null,
      ]);
    });

    it('stays outstanding when the payment fails, and can be tried again', async () => {
      const bill = addBill(asha);
      const first = await open(asha, bill);
      await pay(first, { status: 'failed' });
      await vi.waitFor(
        async () => expect((await rowOf(first.paymentId)).status).toBe('FAILED'),
        WAIT,
      );

      expect(await read(asha, first.paymentId)).toMatchObject({
        status: 'failed',
        failure: 'declined',
        checkout: null,
      });
      expect(await readBill(asha, bill)).toMatchObject({ status: 'open', payments: [] });

      const second = await open(asha, bill);
      expect(second.paymentId).not.toBe(first.paymentId);
      await pay(second);
      await settled(second.paymentId, 'RECORDED');
      expect((await readBill(asha, bill)).duePaise).toBe(0);
    });

    it('can be started again after the patient closed the checkout', async () => {
      const bill = addBill(asha);
      const first = await open(asha, bill);

      const { body } = await call(asha, 'post', `payments/${first.paymentId}/cancel`).expect(200);

      expect(paymentSchema.parse(body)).toMatchObject({ status: 'failed', failure: 'cancelled' });
      expect((await open(asha, bill)).paymentId).not.toBe(first.paymentId);
    });

    it('answers a repeated request with the same payment', async () => {
      const bill = addBill(asha);

      const answers = await Promise.all([open(asha, bill), open(asha, bill), open(asha, bill)]);
      const later = await open(asha, bill);

      for (const answer of answers) {
        expect(answer.paymentId).toBe(later.paymentId);
        expect(orderOf(answer)).toBe(orderOf(later));
      }
      await expect(prisma.paymentAttempt.count()).resolves.toBe(1);
    });

    it('opens a new payment when the amount due has changed', async () => {
      const bill = addBill(asha);
      const first = await open(asha, bill);
      hospitalBills().set(bill.billId, { ...bill, paidPaise: 75_000, balancePaise: 100_000 });

      const second = await open(asha, bill);

      expect(second.amountPaise).toBe(100_000);
      expect((await rowOf(first.paymentId)).status).toBe('FAILED');
    });

    it('is open to only one of two accounts, and only that one can go on', async () => {
      const bill = addBill(asha);
      await prisma.profileLink.create({
        data: { accountId: ravi.accountId, profileId: asha.profileId, relationship: 'SPOUSE' },
      });
      const spouse = { ...ravi, profileId: asha.profileId };

      const answers = await Promise.all([payBill(asha, bill), payBill(spouse, bill)]);

      expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
      const started = paymentSchema.parse(answers.find(({ status }) => status === 201)!.body);
      const refused = answers.find(({ status }) => status === 409)!.body;
      expect(refused.code).toBe('PAYMENT_IN_PROGRESS');
      expect(paymentInProgressSchema.parse(refused).paymentId).toBe(started.paymentId);
      const other = answers[0]!.status === 201 ? spouse : asha;
      expect((await read(other, started.paymentId)).checkout).toBeNull();
      await call(other, 'post', `payments/${started.paymentId}/cancel`).expect(404);
    });

    it('refuses a body that the app should not send', async () => {
      const { billId } = addBill(asha);
      const body = { purpose: 'BILL' as const, targetId: billId };
      await call(asha, 'post', 'payments', { ...body, currency: 'USD' }).expect(400);
      await call(asha, 'post', 'payments', { ...body, purpose: 'PHARMACY_ORDER' }).expect(400);
      await call(asha, 'post', 'payments', { purpose: 'BILL' }).expect(400);
    });

    it('can be tried again at once when the gateway could not be reached', async () => {
      const bill = addBill(asha);
      vi.spyOn(gateway, 'createOrder').mockRejectedValueOnce(new PortError('UNAVAILABLE', 'Down'));

      const { body } = await payBill(asha, bill).expect(503);

      expect(body.code).toBe('PAYMENTS_UNAVAILABLE');
      await open(asha, bill);
    });

    it('does not open a payment for an amount that was read before another one was used', async () => {
      const bill = addBill(asha);
      const first = await open(asha, bill);
      const getBill = billing.getBill.bind(billing);
      vi.spyOn(billing, 'getBill').mockImplementationOnce(async (billId) => {
        const stale = await getBill(billId);
        gateway.simulatePayment(orderOf(first));
        await settlement.check(first.paymentId);
        await settlement.fulfil(first.paymentId);
        return stale;
      });

      const { body } = await payBill(asha, bill).expect(409);

      expect(body).toMatchObject({ code: 'PAYMENT_IN_PROGRESS', paymentId: first.paymentId });
      await expect(prisma.paymentAttempt.count()).resolves.toBe(1);
    });
  });

  describe('an unclear result', () => {
    it('is shown as processing, and blocks a second payment until the gateway knows', async () => {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      const { payment: atGateway } = gateway.simulatePayment(orderOf(payment), {
        status: 'created',
      });

      expect((await read(asha, payment.paymentId)).status).toBe('processing');
      const { body } = await payBill(asha, bill).expect(409);
      expect(body).toMatchObject({ code: 'PAYMENT_IN_PROGRESS', paymentId: payment.paymentId });
      // Nor can it be given up, however long it takes.
      await prisma.paymentAttempt.update({
        where: { id: payment.paymentId },
        data: { expiresAt: new Date(Date.now() - HOUR) },
      });
      const cancelled = await call(asha, 'post', `payments/${payment.paymentId}/cancel`);
      expect(cancelled.body.status).toBe('processing');

      gateway.simulatePaymentResult(atGateway.gatewayPaymentId, 'captured');
      // Without any webhook: reading the payment asks the gateway.
      expect((await read(asha, payment.paymentId)).status).toBe('paid');
      await settled(payment.paymentId, 'RECORDED');
    });

    it('is settled by the sweep when no webhook ever came', async () => {
      const bill = addBill(asha);
      const paid = await open(asha, bill);
      gateway.simulatePayment(orderOf(paid));
      const unpaid = await open(asha, addBill(asha));
      await prisma.paymentAttempt.updateMany({
        data: { createdAt: new Date(Date.now() - HOUR), expiresAt: new Date(Date.now() - 1) },
      });

      await queue.add('sweep', {});

      await settled(paid.paymentId, 'RECORDED');
      await vi.waitFor(
        async () =>
          expect(await rowOf(unpaid.paymentId)).toMatchObject({
            status: 'FAILED',
            failureReason: 'EXPIRED',
          }),
        WAIT,
      );
      expect((await readBill(asha, bill)).duePaise).toBe(0);
    });

    it('is still processing while the gateway cannot be asked', async () => {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      vi.spyOn(gateway, 'listOrderPayments').mockRejectedValue(
        new PortError('UNAVAILABLE', 'Down'),
      );

      expect((await read(asha, payment.paymentId)).status).toBe('processing');
      await payBill(asha, bill).expect(503);
      await call(asha, 'post', `payments/${payment.paymentId}/cancel`).expect(503);
      expect((await rowOf(payment.paymentId)).status).toBe('PENDING');
    });

    it('that counted as failed still counts as paid when the bank confirms it late', async () => {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      await call(asha, 'post', `payments/${payment.paymentId}/cancel`).expect(200);
      gateway.simulatePayment(orderOf(payment));

      await queue.add('recheck', {});

      await settled(payment.paymentId, 'RECORDED');
      expect(await read(asha, payment.paymentId)).toMatchObject({ status: 'paid', failure: null });
      expect((await readBill(asha, bill)).duePaise).toBe(0);
    });
  });

  describe('the webhook', () => {
    it('is refused without a correct signature, and changes nothing', async () => {
      const payment = await open(asha, addBill(asha));
      const { rawBody, signature } = gateway.simulatePayment(orderOf(payment));

      const { body } = await send({ rawBody, signature: 'ab'.repeat(32) }).expect(401);
      await send({ rawBody: rawBody.replace('175000', '1'), signature }).expect(401);
      await api.call('post', 'payments/webhook').expect(401);

      expect(body.code).toBe('INVALID_SIGNATURE');
      expect((await rowOf(payment.paymentId)).status).toBe('PENDING');
    });

    it('is checked against the exact bytes, not the parsed body', async () => {
      const payment = await open(asha, addBill(asha));
      const { rawBody, signature } = gateway.simulatePayment(orderOf(payment));

      await send({ rawBody: ` ${rawBody}`, signature }).expect(401);
    });

    it('does not count as a payment that the gateway itself does not know', async () => {
      const payment = await open(asha, addBill(asha));
      const claim = { gatewayOrderId: orderOf(payment), amountPaise: 175_000, status: 'captured' };
      const rawBody = JSON.stringify({ event: 'payment.captured', payload: { payment: claim } });
      const signature = createHmac('sha256', MOCK_WEBHOOK_SECRET).update(rawBody).digest('hex');
      const ask = vi.spyOn(gateway, 'listOrderPayments');

      await send({ rawBody, signature }).expect(204);

      await vi.waitFor(() => expect(ask).toHaveBeenCalled(), WAIT);
      await settlement.check(payment.paymentId);
      expect((await rowOf(payment.paymentId)).status).toBe('PENDING');
    });

    it('is harmless when repeated, or about an order we do not know', async () => {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      const result = await pay(payment);
      await Promise.all([send(result).expect(204), send(result).expect(204)]);
      await settled(payment.paymentId, 'RECORDED');
      await send(result).expect(204);

      const order = await gateway.createOrder({
        amountPaise: 100,
        currency: 'INR',
        receipt: 'other',
        idempotencyKey: randomUUID(),
      });
      await send(gateway.simulatePayment(order.gatewayOrderId)).expect(204);

      await settlement.check(payment.paymentId);
      await expect(prisma.paymentAttempt.count()).resolves.toBe(1);
      await expect(prisma.refund.count()).resolves.toBe(0);
      expect((await readBill(asha, bill)).paidPaise).toBe(175_000);
    });
  });

  describe('money that has arrived', () => {
    it('is posted to the hospital later when its system is down', async () => {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      const post = vi
        .spyOn(billing, 'postPayment')
        .mockRejectedValue(new PortError('UNAVAILABLE', 'Down'));
      await pay(payment);
      await vi.waitFor(() => expect(post).toHaveBeenCalled(), WAIT);

      expect(await read(asha, payment.paymentId)).toMatchObject({
        status: 'paid',
        outcome: 'pending',
        document: null,
      });
      const { body } = await call(asha, 'get', `payments/${payment.paymentId}/receipt`).expect(409);
      expect(body.code).toBe('RECEIPT_NOT_AVAILABLE');
      // At the hospital the bill still looks unpaid, but it must not be paid again.
      expect((await payBill(asha, bill).expect(409)).body.code).toBe('PAYMENT_IN_PROGRESS');

      // Redis has lost the job.
      await queue.obliterate({ force: true });
      post.mockRestore();
      await prisma.$executeRaw`UPDATE payment_attempts SET updated_at = now() - interval '1 hour'`;
      await queue.add('sweep', {});

      await settled(payment.paymentId, 'RECORDED');
      expect((await readBill(asha, bill)).duePaise).toBe(0);
    });

    it('is recorded once when the answer of the hospital was lost', async () => {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      const postPayment = billing.postPayment.bind(billing);
      vi.spyOn(billing, 'postPayment').mockImplementationOnce(async (posting) => {
        await postPayment(posting);
        throw new PortError('UNAVAILABLE', 'No answer');
      });
      await pay(payment);

      await settled(payment.paymentId, 'RECORDED');
      expect((await readBill(asha, bill)).paidPaise).toBe(175_000);
    });

    it('is refunded when the bill was paid at the counter meanwhile', async () => {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      hospitalBills().set(bill.billId, {
        ...bill,
        paidPaise: 175_000,
        balancePaise: 0,
        status: 'paid',
      });
      await pay(payment);
      await settled(payment.paymentId, 'REFUNDED');

      expect(await read(asha, payment.paymentId)).toMatchObject({
        status: 'paid',
        outcome: 'refunded',
        document: null,
        refund: { amountPaise: 175_000, status: 'started', processedAt: null },
      });
      await expect(prisma.notification.findMany()).resolves.toEqual([
        expect.objectContaining({
          accountId: asha.accountId,
          category: 'PAYMENTS',
          title: 'Refund started',
          body:
            'Your payment of Rs 1,750.00 was not needed or came too late, ' +
            'and is being sent back to you.',
        }),
      ]);
    });

    it('is refunded when a first try and a second one both succeed', async () => {
      const bill = addBill(asha);
      const first = await open(asha, bill);
      await call(asha, 'post', `payments/${first.paymentId}/cancel`).expect(200);
      const second = await open(asha, bill);
      await pay(second);
      await settled(second.paymentId, 'RECORDED');

      await pay(first);

      await settled(first.paymentId, 'REFUNDED');
      expect((await readBill(asha, bill)).paidPaise).toBe(175_000);
      await expect(prisma.refund.findMany()).resolves.toEqual([
        expect.objectContaining({ paymentAttemptId: first.paymentId, amountPaise: 175_000 }),
      ]);
    });

    it('is refunded when the same order is paid twice', async () => {
      const payment = await open(asha, addBill(asha));
      await pay(payment);
      await settled(payment.paymentId, 'RECORDED');
      const { payment: again } = gateway.simulatePayment(orderOf(payment));

      await Promise.all([1, 2, 3].map(() => settlement.check(payment.paymentId)));

      const extra = await prisma.paymentAttempt.findUniqueOrThrow({
        where: { gatewayPaymentId: again.gatewayPaymentId },
      });
      expect(extra.id).not.toBe(payment.paymentId);
      await settled(extra.id, 'REFUNDED');
      expect((await rowOf(payment.paymentId)).outcome).toBe('RECORDED');
      await expect(prisma.refund.findMany()).resolves.toEqual([
        expect.objectContaining({ paymentAttemptId: extra.id, amountPaise: 175_000 }),
      ]);
    });

    it('is refunded when it is not the amount that was asked for', async () => {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      await send(gateway.simulatePayment(orderOf(payment), { amountPaise: 100 })).expect(204);
      await settled(payment.paymentId, 'REFUNDED');

      expect(await read(asha, payment.paymentId)).toMatchObject({
        amountPaise: 100,
        refund: { amountPaise: 100 },
      });
      expect((await readBill(asha, bill)).duePaise).toBe(175_000);
    });

    it('is refunded once when the answer about the refund was lost and two runs meet', async () => {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      hospitalBills().delete(bill.billId);
      const createRefund = gateway.createRefund.bind(gateway);
      const spy = vi.spyOn(gateway, 'createRefund').mockImplementationOnce(async (refund) => {
        await createRefund(refund);
        throw new PortError('UNAVAILABLE', 'No answer');
      });
      await pay(payment);
      await vi.waitFor(() => expect(spy).toHaveBeenCalled(), WAIT);

      await Promise.all([1, 2].map(() => settlement.fulfil(payment.paymentId)));

      const { outcome, gatewayPaymentId } = await rowOf(payment.paymentId);
      expect(outcome).toBe('REFUNDED');
      const { refunds } = gateway as unknown as {
        refunds: Map<string, { gatewayPaymentId: string }>;
      };
      const sent = [...refunds.values()].filter(
        (item) => item.gatewayPaymentId === gatewayPaymentId,
      );
      expect(sent).toHaveLength(1);
      await expect(prisma.notification.count()).resolves.toBe(1);
    });

    it('is recorded for a bill although the account was deleted meanwhile', async () => {
      const payment = await open(asha, addBill(asha));
      await prisma.account.update({ where: { id: asha.accountId }, data: { status: 'DISABLED' } });

      await pay(payment);

      await settled(payment.paymentId, 'RECORDED');
    });
  });

  describe('the status of a refund', () => {
    async function refunded() {
      const bill = addBill(asha);
      const payment = await open(asha, bill);
      hospitalBills().delete(bill.billId);
      await pay(payment);
      await settled(payment.paymentId, 'REFUNDED');
      const refund = await prisma.refund.findFirstOrThrow();
      return { payment, refund, gatewayRefundId: refund.gatewayRefundId! };
    }

    it('becomes processed, with the date, once the gateway says so', async () => {
      const { payment, refund, gatewayRefundId } = await refunded();
      const result = gateway.simulateRefundResult(gatewayRefundId, 'processed');

      await Promise.all([send(result).expect(204), send(result).expect(204)]);

      await vi.waitFor(
        async () =>
          expect((await read(asha, payment.paymentId)).refund).toEqual({
            amountPaise: 175_000,
            status: 'processed',
            processedAt: expect.any(String),
          }),
        WAIT,
      );
      await api.app.get(RefundStatusService).check(refund.id);
      const messages = await prisma.notification.findMany({ orderBy: { createdAt: 'asc' } });
      expect(messages.map(({ title }) => title)).toEqual(['Refund started', 'Refund completed']);
      const { body } = await call(asha, 'get', 'payments').expect(200);
      expect(paymentListSchema.parse(body).payments).toEqual([await read(asha, payment.paymentId)]);
    });

    it('is found without a webhook, also when it failed', async () => {
      const { payment, gatewayRefundId } = await refunded();
      gateway.simulateRefundResult(gatewayRefundId, 'failed');

      await queue.add('recheck', {});

      await vi.waitFor(
        async () => expect((await read(asha, payment.paymentId)).refund?.status).toBe('failed'),
        WAIT,
      );
    });
  });

  describe('paying for an appointment', () => {
    async function hold(person: Person, mode: ConsultationMode = 'video') {
      const now = Date.now();
      const slots = await scheduling.listSlots({
        doctorId: 'DR-001',
        branchId: 'BR-AMP',
        mode,
        from: new Date(now + DAY_MS).toISOString(),
        to: new Date(now + 14 * DAY_MS).toISOString(),
      });
      const { slotId, doctorId, branchId } = slots.find((slot) => !usedSlots.has(slot.slotId))!;
      usedSlots.add(slotId);
      const body = { doctorId, branchId, mode, slotId, payment: 'now' };
      const answer = await call(person, 'post', 'appointments', body).expect(201);
      const booking = bookingSchema.parse(answer.body);
      if (booking.status !== 'awaiting-payment') throw new Error('Expected a hold');
      return { ...booking, request: body };
    }
    const payHold = (person: Person, holdId: string) =>
      start(person, { purpose: 'APPOINTMENT', targetId: holdId });
    async function openHold(person: Person, holdId: string) {
      return paymentSchema.parse((await payHold(person, holdId).expect(201)).body);
    }
    const runOut = (id: string) =>
      prisma.appointmentHold.update({
        where: { id },
        data: { expiresAt: new Date(Date.now() - 1) },
      });

    it('books the slot that was held, and has a receipt of its own', async () => {
      const { holdId, amountPaise, expiresAt } = await hold(asha);

      const payment = await openHold(asha, holdId);

      expect(payment).toMatchObject({ amountPaise, targetId: holdId, appointmentId: null });
      // Nobody should pay once the slot has gone.
      expect(payment.checkout!.expiresAt).toBe(expiresAt);

      const { payment: atGateway } = await pay(payment);
      await settled(payment.paymentId, 'BOOKED');

      const paid = await read(asha, payment.paymentId);
      expect(paid).toMatchObject({ status: 'paid', outcome: 'booked', refund: null });
      const { body } = await call(asha, 'get', 'appointments').expect(200);
      expect(body.upcoming).toEqual([
        expect.objectContaining({ appointmentId: paid.appointmentId, status: 'confirmed' }),
      ]);
      const receipt = await call(asha, 'get', `payments/${paid.paymentId}/receipt`).expect(200);
      expect((await PDFDocument.load(receipt.body)).getTitle()).toBe('Payment receipt');
      const text = await pdfText(receipt.body);
      expect(text).toContain('Wellness Hospitals - Ameerpet');
      expect(text).toContain('Rs 480.00');
      expect(text.replace(/\n/g, ' ')).toContain(`Consultation fee, booking ${paid.appointmentId}`);
      expect(text).toContain(atGateway.gatewayPaymentId);
      expect((await payHold(asha, holdId).expect(409)).body.code).toBe('NOTHING_DUE');
    });

    it('tells the patient when it came too late, and refunds it', async () => {
      const { holdId, amountPaise } = await hold(asha);
      const payment = await openHold(asha, holdId);
      await runOut(holdId);
      await api.app.get(HoldService).release(holdId);

      await pay(payment);
      await settled(payment.paymentId, 'REFUNDED');

      expect(await read(asha, payment.paymentId)).toMatchObject({
        outcome: 'refunded',
        appointmentId: null,
        document: null,
        refund: { amountPaise, status: 'started' },
      });
      await expect(prisma.notification.findMany()).resolves.toEqual([
        expect.objectContaining({ accountId: asha.accountId, title: 'Refund started' }),
      ]);
      expect((await call(asha, 'get', 'appointments')).body.upcoming).toEqual([]);
    });

    it("refuses a hold that is over, someone else's, or not there", async () => {
      const { holdId } = await hold(asha);
      const other = await payHold(ravi, holdId).expect(404);
      const unknown = await payHold(asha, randomUUID()).expect(404);
      await payHold(asha, 'not-an-id').expect(404);
      expect(other.body).toEqual(unknown.body);
      expect(other.body.code).toBe('HOLD_NOT_FOUND');

      await runOut(holdId);
      expect((await payHold(asha, holdId).expect(409)).body.code).toBe('HOLD_EXPIRED');
      await api.app.get(HoldService).release(holdId);
      expect((await payHold(asha, holdId).expect(409)).body.code).toBe('HOLD_EXPIRED');
      await expect(prisma.paymentAttempt.count()).resolves.toBe(0);
    });

    it('takes the amount from the server, never from the app', async () => {
      const { holdId } = await hold(asha);
      const body = { purpose: 'APPOINTMENT', targetId: holdId, amountPaise: 1 };

      const answer = await call(asha, 'post', 'payments', body).expect(400);

      expect(answer.body.fields).toContain('amountPaise');
    });

    it('refunds one of two payments for the same slot, also when they arrive together', async () => {
      const { holdId, amountPaise } = await hold(asha);
      const first = await openHold(asha, holdId);
      await call(asha, 'post', `payments/${first.paymentId}/cancel`).expect(200);
      const second = await openHold(asha, holdId);

      await Promise.all([pay(first), pay(second)]);

      await vi.waitFor(async () => {
        const rows = await prisma.paymentAttempt.findMany();
        expect(rows.map(({ outcome }) => outcome).sort()).toEqual(['BOOKED', 'REFUNDED']);
      }, WAIT);
      await expect(prisma.refund.findMany()).resolves.toEqual([
        expect.objectContaining({ amountPaise }),
      ]);
    });

    it('is refunded when the appointment was cancelled before the payment arrived', async () => {
      const held = await hold(asha, 'in-person');
      const payment = await openHold(asha, held.holdId);
      // The patient pays at the branch after all, and then cancels.
      const atBranch = { ...held.request, payment: 'at-branch' };
      const booked = await call(asha, 'post', 'appointments', atBranch).expect(201);
      const { appointmentId } = booked.body.appointment;
      await call(asha, 'post', `appointments/${appointmentId}/cancel`).expect(200);

      await pay(payment);
      await settled(payment.paymentId, 'REFUNDED');

      await api.app.get(ChangeService).settle(appointmentId);
      const refunds = await prisma.refund.findMany();
      expect(refunds).toEqual([
        expect.objectContaining({ paymentAttemptId: payment.paymentId, status: 'INITIATED' }),
      ]);
      expect(refunds[0]!.gatewayRefundId).not.toBeNull();
    });

    it('is booked later when the hospital system is down', async () => {
      const { holdId } = await hold(asha);
      const payment = await openHold(asha, holdId);
      const confirm = vi
        .spyOn(scheduling, 'confirmHold')
        .mockRejectedValueOnce(new PortError('UNAVAILABLE', 'Down'));
      await pay(payment);
      await vi.waitFor(() => expect(confirm).toHaveBeenCalled(), WAIT);

      expect((await read(asha, payment.paymentId)).outcome).toBe('pending');
      await settled(payment.paymentId, 'BOOKED');
    });
  });

  it('can be paid through the mock checkout in local development', async () => {
    const payment = await open(asha, addBill(asha));

    await api.call('post', `mock-checkout/${orderOf(payment)}`, { result: 'captured' }).expect(204);

    expect((await read(asha, payment.paymentId)).status).toBe('paid');
    await api.call('post', 'mock-checkout/order_unknown', { result: 'captured' }).expect(404);
  });

  it("does not show someone else's payment or receipt", async () => {
    const payment = await open(asha, addBill(asha));
    await pay(payment);
    await settled(payment.paymentId, 'RECORDED');

    await call(ravi, 'get', `payments/${payment.paymentId}`).expect(404);
    await call(ravi, 'get', `payments/${payment.paymentId}/receipt`).expect(404);
    await call(ravi, 'post', `payments/${payment.paymentId}/cancel`).expect(404);
    expect((await call(ravi, 'get', 'payments').expect(200)).body.payments).toEqual([]);
  });
});
