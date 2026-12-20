import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { countFromEnv } from '../config/env.js';
import { isUniqueViolation } from '../database/errors.js';
import { PrismaService } from '../database/prisma.service.js';
import type { PaymentAttempt, Prisma } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import {
  PayableService,
  type Payable,
  type PayablePurpose,
  type Payer,
} from './payable.service.js';
import { describePayment } from './payment-view.js';
import { SettlementService } from './settlement.service.js';

const MINUTE_MS = 60_000;
const LIST_LENGTH = 100;

export type PaymentDetails = ReturnType<typeof describePayment>;

export interface PaymentRequest {
  purpose: PayablePurpose;
  targetId: string;
  /** How much of a bill or deposit to pay. Not asked for an appointment, which has one price. */
  amountPaise?: number;
}

/** Waiting for the gateway, or paid but not yet on the bill or booked. */
const IN_PROGRESS = {
  OR: [{ status: 'PENDING' }, { status: 'PAID', outcome: null }],
} satisfies Prisma.PaymentAttemptWhereInput;

/** Payments as the patient makes and sees them. `SettlementService` deals with the money. */
@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);
  private readonly timeoutMs = countFromEnv('PAYMENT_TIMEOUT_MINUTES', 30) * MINUTE_MS;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gateway: PaymentGateway,
    private readonly scheduling: SchedulingPort,
    private readonly payables: PayableService,
    private readonly settlement: SettlementService,
  ) {}

  /**
   * Opens a payment for what is due, or for part of it. There is only ever one in progress for the same thing. The
   * same request sent again, for example after a lost connection, gets the same payment.
   */
  async start(payer: Payer, request: PaymentRequest, isRetry = false): Promise<PaymentDetails> {
    const { purpose, targetId } = request;
    const startedAt = new Date();
    const payable = await this.payables.find(payer, purpose, targetId);
    const unpaid = await this.unpaidAttempt(payer, request);
    const amountPaise = this.requireAmount(payable, request.amountPaise);

    const timeout = startedAt.getTime() + this.timeoutMs;
    const expiresAt = new Date(Math.min(timeout, payable.closesAt?.getTime() ?? Infinity));
    if (unpaid?.amountPaise === amountPaise) {
      const { count } = await this.prisma.paymentAttempt.updateMany({
        where: { id: unpaid.id, status: 'PENDING' },
        data: { expiresAt },
      });
      if (count > 0) return this.open(unpaid);
    } else if (unpaid) {
      await this.settlement.fail(unpaid.id, 'CANCELLED');
    }

    const { branchId, hasTaxInvoice } = payable;
    const attempt = { purpose, targetId, branchId, amountPaise, hasTaxInvoice, expiresAt };
    let created: PaymentAttempt;
    try {
      created = await this.create(payer, attempt, startedAt);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Another request has just opened one.
      if (isRetry) throw inProgress(null);
      return this.start(payer, request, true);
    }
    return this.open(created);
  }

  /**
   * The patient closed the checkout without paying, so they can start again. A payment that the
   * bank is already working on goes on.
   */
  async cancel(payer: Payer, paymentId: string): Promise<PaymentDetails> {
    const mine = { id: paymentId, ...payer };
    if ((await this.prisma.paymentAttempt.count({ where: mine })) === 0) throw notFound();
    const state = await this.settlement.check(paymentId).catch(gatewayDown);
    if (state === 'open') await this.settlement.fail(paymentId, 'CANCELLED');
    return this.read(payer, paymentId);
  }

  /** A payment as it is now: one that is in progress is first looked up at the gateway. */
  async get(payer: Payer, paymentId: string): Promise<PaymentDetails> {
    const payment = await this.read(payer, paymentId);
    if (payment.status !== 'processing') return payment;
    await this.settlement.check(paymentId).catch((error: unknown) => {
      // The app asks again, and so does the sweep.
      if (!(error instanceof PortError)) throw error;
      this.logger.warn({ paymentId, err: error }, 'The gateway could not be asked');
    });
    return this.read(payer, paymentId);
  }

  /** The latest payments of one person, with their refunds, but without the tries that failed. */
  list(payer: Payer, target: Prisma.PaymentAttemptWhereInput = {}): Promise<PaymentDetails[]> {
    const { profileId } = payer;
    return this.describe(payer, { profileId, status: { not: 'FAILED' }, ...target });
  }

  /** The IDs of the payments in progress, by the ID of what they are for. */
  async inProgress(purpose: PayablePurpose, targetIds: string[]): Promise<Map<string, string>> {
    const payments = await this.prisma.paymentAttempt.findMany({
      where: { purpose, targetId: { in: targetIds }, ...IN_PROGRESS },
    });
    return new Map(payments.map(({ targetId, id }) => [targetId, id]));
  }

  private async read(payer: Payer, id: string): Promise<PaymentDetails> {
    const [payment] = await this.describe(payer, { id, profileId: payer.profileId });
    if (!payment) throw notFound();
    return payment;
  }

  private async describe(
    { accountId }: Payer,
    where: Prisma.PaymentAttemptWhereInput,
  ): Promise<PaymentDetails[]> {
    const [payments, branches] = await Promise.all([
      this.prisma.paymentAttempt.findMany({
        where,
        include: { refunds: true },
        orderBy: { createdAt: 'desc' },
        take: LIST_LENGTH,
      }),
      this.scheduling.listBranches(),
    ]);
    return payments.map((payment) => {
      // Another account linked to the same person sees the payment, but cannot take it over.
      const isOwn = payment.accountId === accountId;
      return describePayment(payment, branches, isOwn ? this.gateway.checkoutKey : undefined);
    });
  }

  /**
   * The attempt in progress for the same thing, if this account can simply go on with it. Throws
   * if it has to be waited for.
   */
  private async unpaidAttempt(
    { accountId }: Payer,
    { purpose, targetId }: PaymentRequest,
  ): Promise<PaymentAttempt | null> {
    const attempt = await this.prisma.paymentAttempt.findFirst({
      where: { purpose, targetId, ...IN_PROGRESS },
    });
    if (!attempt) return null;
    if (attempt.status === 'PENDING') {
      const state = await this.settlement.check(attempt.id).catch(gatewayDown);
      if (state === 'open' && attempt.accountId === accountId) return attempt;
      const { status } = await this.prisma.paymentAttempt.findUniqueOrThrow({
        where: { id: attempt.id },
      });
      if (status === 'FAILED') return null;
    }
    throw inProgress(attempt.id);
  }

  private requireAmount(
    { duePaise, minimumPaise, closesAt }: Payable,
    amountPaise = duePaise,
  ): number {
    if (duePaise === 0) {
      throw apiError(HttpStatus.CONFLICT, 'NOTHING_DUE', 'There is nothing left to pay here.');
    }
    if (closesAt && closesAt <= new Date()) {
      throw apiError(
        HttpStatus.CONFLICT,
        'HOLD_EXPIRED',
        'This time is no longer held for you. Please choose a time again.',
      );
    }
    if (amountPaise < minimumPaise) {
      throw apiError(
        HttpStatus.CONFLICT,
        'AMOUNT_TOO_LOW',
        'This is less than the smallest amount that can be paid.',
        { minimumPaise, duePaise },
      );
    }
    if (amountPaise > duePaise) {
      throw apiError(HttpStatus.CONFLICT, 'AMOUNT_TOO_HIGH', 'This is more than what is due.', {
        minimumPaise,
        duePaise,
      });
    }
    return amountPaise;
  }

  private create(
    payer: Payer,
    attempt: Pick<
      PaymentAttempt,
      'purpose' | 'targetId' | 'branchId' | 'amountPaise' | 'hasTaxInvoice' | 'expiresAt'
    >,
    startedAt: Date,
  ): Promise<PaymentAttempt> {
    const { purpose, targetId, amountPaise } = attempt;
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.paymentAttempt.create({
        data: { ...attempt, ...payer, idempotencyKey: randomUUID() },
      });
      // Paid after the amount due was read, so that amount is no longer right.
      const justPaid = await tx.paymentAttempt.findFirst({
        where: {
          purpose,
          targetId,
          status: 'PAID',
          OR: [{ outcome: null }, { updatedAt: { gte: startedAt } }],
        },
      });
      if (justPaid) throw inProgress(justPaid.id);
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: payer.accountId },
          action: 'payment.started',
          profileId: payer.profileId,
          entity: { type: 'payment', id: created.id },
          metadata: { amountPaise },
        },
        tx,
      );
      return created;
    });
  }

  /** Gets the order for the checkout. Asking twice for the same attempt gives the same order. */
  private async open(attempt: PaymentAttempt): Promise<PaymentDetails> {
    const { id, accountId, profileId, amountPaise, idempotencyKey } = attempt;
    if (!attempt.gatewayOrderId) {
      const order = await this.gateway
        .createOrder({ amountPaise, currency: 'INR', receipt: id, idempotencyKey })
        .catch(async (error: unknown) => {
          // Nobody has seen an order, so nobody can pay: the patient can try again at once.
          await this.prisma.paymentAttempt.updateMany({
            where: { id, status: 'PENDING', gatewayOrderId: null },
            data: { status: 'FAILED', failureReason: 'CANCELLED' },
          });
          return gatewayDown(error);
        });
      const { count } = await this.prisma.paymentAttempt.updateMany({
        where: { id, status: 'PENDING' },
        data: { gatewayOrderId: order.gatewayOrderId },
      });
      if (count === 0) throw unavailable();
    }
    return this.read({ accountId, profileId: profileId! }, id);
  }
}

function notFound() {
  return apiError(HttpStatus.NOT_FOUND, 'PAYMENT_NOT_FOUND', 'This payment was not found.');
}

function inProgress(paymentId: string | null) {
  return apiError(
    HttpStatus.CONFLICT,
    'PAYMENT_IN_PROGRESS',
    'A payment for this is still being processed.',
    { paymentId },
  );
}

function unavailable() {
  return apiError(
    HttpStatus.SERVICE_UNAVAILABLE,
    'PAYMENTS_UNAVAILABLE',
    'Online payment is not available right now. Try again in a few minutes.',
  );
}

function gatewayDown(error: unknown): never {
  if (!(error instanceof PortError)) throw error;
  new Logger(PaymentService.name).error({ err: error }, 'The payment gateway failed');
  throw unavailable();
}
