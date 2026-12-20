import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { HoldService } from '../appointments/hold.service.js';
import { AuditService } from '../audit/audit.service.js';
import { isUniqueViolation } from '../database/errors.js';
import { PrismaService } from '../database/prisma.service.js';
import type { PaymentAttempt, PaymentOutcome, Prisma } from '../generated/prisma/client.js';
import {
  BillingPort,
  type PaymentTarget,
  type Receipt,
} from '../integrations/ports/billing.port.js';
import { PortError } from '../integrations/ports/common.js';
import { PaymentGateway, type GatewayPayment } from '../integrations/ports/payment-gateway.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { OrderBalanceService } from '../pharmacy/order-balance.service.js';
import { PaymentJobs } from './payment-jobs.js';
import { PaymentNoticeService } from './payment-notice.service.js';
import { RefundService } from './refund.service.js';
import { formatRupees } from './rupees.js';

export type FailureReason = 'DECLINED' | 'CANCELLED' | 'EXPIRED';

/** `open`: nobody has begun to pay. `waiting`: the bank is still working on it. */
export type AttemptState = 'open' | 'waiting' | 'ended';

const ACTOR = { type: 'SYSTEM' as const, id: 'payments' };
const refundBatch = (paymentId: string) => `payment:${paymentId}`;

/**
 * Follows a payment from the gateway to what it was for. `check` asks the gateway what happened and
 * records it. `fulfil` then puts the money on the bill, books the appointment or places the pharmacy
 * order, or refunds it if that is not possible. Every step can be repeated, and can meet itself.
 */
@Injectable()
export class SettlementService {
  private readonly logger = new Logger(SettlementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gateway: PaymentGateway,
    private readonly billing: BillingPort,
    private readonly scheduling: SchedulingPort,
    private readonly holds: HoldService,
    private readonly orders: OrderBalanceService,
    private readonly refunds: RefundService,
    private readonly notices: PaymentNoticeService,
    private readonly jobs: PaymentJobs,
  ) {}

  /** Asks the gateway about an attempt, also one that had failed: money can still arrive for it. */
  async check(paymentId: string): Promise<AttemptState> {
    const attempt = await this.prisma.paymentAttempt.findUnique({ where: { id: paymentId } });
    if (!attempt) return 'ended';
    const { gatewayOrderId, status, expiresAt } = attempt;
    const payments = gatewayOrderId ? await this.gateway.listOrderPayments(gatewayOrderId) : [];
    const captured = payments.filter((payment) => payment.status === 'captured');
    for (const payment of captured) await this.recordMoney(attempt, payment);
    if (captured.length > 0 || status !== 'PENDING') return 'ended';
    if (payments.some((payment) => ['created', 'authorized'].includes(payment.status))) {
      return 'waiting';
    }
    // Or refunded by staff at the gateway, which leaves as little to settle.
    if (payments.length > 0) await this.fail(paymentId, 'DECLINED');
    else if (expiresAt && expiresAt <= new Date()) await this.fail(paymentId, 'EXPIRED');
    else return 'open';
    return 'ended';
  }

  /** Ends an attempt that has not been paid, so that the patient can try again. */
  async fail(paymentId: string, failureReason: FailureReason): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.paymentAttempt.updateMany({
        where: { id: paymentId, status: 'PENDING' },
        data: { status: 'FAILED', failureReason },
      });
      if (count === 0) return;
      await this.audit.record(
        {
          actor: ACTOR,
          action: 'payment.failed',
          outcome: 'FAILED',
          entity: { type: 'payment', id: paymentId },
          metadata: { reason: failureReason },
        },
        tx,
      );
    });
  }

  /** Puts a paid attempt to its use, or sends the money back. */
  async fulfil(paymentId: string): Promise<void> {
    const payment = await this.prisma.paymentAttempt.findUnique({
      where: { id: paymentId, status: 'PAID', outcome: null },
    });
    if (!payment) return;
    const batch = refundBatch(paymentId);
    // Recorded together with the payment, or by an earlier run that stopped before sending it.
    const isRefused = await this.prisma.refund.count({
      where: { idempotencyKey: { startsWith: `${batch}:` } },
    });
    const { outcome, hisReceiptId } =
      isRefused > 0 ? { outcome: 'REFUNDED' as const } : await this.use(payment);
    if (outcome === 'REFUNDED') await this.refunds.send(batch);
    await this.finish(payment, outcome, hisReceiptId);
  }

  private async use(
    payment: PaymentAttempt,
  ): Promise<{ outcome: PaymentOutcome; hisReceiptId?: string }> {
    if (payment.purpose === 'APPOINTMENT') return { outcome: await this.book(payment) };
    if (payment.purpose === 'PHARMACY_ORDER') return { outcome: await this.orders.use(payment) };
    const receipt = await this.billing
      .postPayment({
        target: targetOf(payment),
        amountPaise: payment.amountPaise,
        gatewayPaymentId: payment.gatewayPaymentId!,
        paidAt: payment.paidAt!.toISOString(),
      })
      .catch((error: unknown): Receipt | null => {
        // Without an answer it is tried again: the same payment is never recorded twice.
        if (!(error instanceof PortError) || error.code === 'UNAVAILABLE') throw error;
        return null;
      });
    if (receipt) return { outcome: 'RECORDED', hisReceiptId: receipt.receiptId };
    const reason = 'The hospital system did not accept the payment: it was no longer due';
    const item = { type: 'payment' as const, id: payment.id };
    await this.refunds.prepare(refundBatch(payment.id), item, reason);
    return { outcome: 'REFUNDED' };
  }

  private async book({ id }: PaymentAttempt): Promise<PaymentOutcome> {
    if ((await this.holds.confirmPaid(id)) === 'refunded') return 'REFUNDED';
    const { appointmentId } = await this.prisma.paymentAttempt.findUniqueOrThrow({ where: { id } });
    const appointment = await this.scheduling.getAppointment(appointmentId!);
    if (appointment?.status !== 'cancelled') return 'BOOKED';
    // The slot was booked to pay at the branch, and cancelled before this payment arrived. The
    // batch is that of the cancellation, so that the two can never refund the same money twice.
    const batch = `cancel:${appointmentId}`;
    const reason = 'The appointment was cancelled before the payment arrived';
    await this.refunds.prepare(batch, { type: 'payment', id }, reason);
    await this.refunds.send(batch);
    return 'REFUNDED';
  }

  private async finish(
    payment: PaymentAttempt,
    outcome: PaymentOutcome,
    hisReceiptId?: string,
  ): Promise<void> {
    const { id, accountId, profileId, amountPaise } = payment;
    const messages = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.paymentAttempt.updateMany({
        where: { id, outcome: null },
        data: { outcome, hisReceiptId },
      });
      if (count === 0) return [];
      await this.audit.record(
        {
          actor: ACTOR,
          action: `payment.${outcome.toLowerCase()}`,
          profileId: profileId ?? undefined,
          entity: { type: 'payment', id },
        },
        tx,
      );
      if (outcome !== 'REFUNDED') return [];
      const isStuck = await tx.refund.count({ where: { paymentAttemptId: id, status: 'FAILED' } });
      const result = isStuck
        ? 'and could not be sent back. Please contact the branch.'
        : 'and is being sent back to you.';
      const message = {
        title: isStuck ? 'Refund delayed' : 'Refund started',
        body: `Your payment of ${formatRupees(amountPaise)} was not needed or came too late, ${result}`,
      };
      return this.notices.addToInbox({ id, accountId, profileId }, message, tx);
    });
    await this.notices.push(messages);
  }

  /**
   * Records captured money, once for each payment at the gateway. Money that nobody asked for gets
   * its refund recorded at the same moment, so that it cannot be forgotten.
   */
  private async recordMoney(attempt: PaymentAttempt, payment: GatewayPayment): Promise<void> {
    const { gatewayPaymentId, amountPaise, method, paidAt } = payment;
    const { accountId, profileId, branchId, purpose, targetId } = attempt;
    const money = {
      status: 'PAID' as const,
      gatewayPaymentId,
      // The ledger says what arrived, not what was expected.
      amountPaise,
      method,
      paidAt: paidAt ? new Date(paidAt) : new Date(),
      failureReason: null,
    };
    const saved = await this.prisma
      .$transaction(async (tx) => {
        const isTakenTwice =
          purpose === 'APPOINTMENT' && (await this.isHoldPaid(targetId, attempt.id, tx));
        const { count } = await tx.paymentAttempt.updateMany({
          where: { id: attempt.id, status: { not: 'PAID' } },
          data: money,
        });
        let { id } = attempt;
        if (count === 0) {
          const known = await tx.paymentAttempt.count({ where: { gatewayPaymentId } });
          if (known > 0) return null;
          id = randomUUID();
          const whatFor = { accountId, profileId, branchId, purpose, targetId };
          await tx.paymentAttempt.create({
            data: { id, ...whatFor, ...money, idempotencyKey: `again:${gatewayPaymentId}` },
          });
        }
        const problem =
          count === 0 || isTakenTwice
            ? 'It had already been paid'
            : amountPaise !== attempt.amountPaise
              ? 'The amount paid was not the amount asked for'
              : null;
        if (problem) {
          await this.refunds.prepare(refundBatch(id), { type: 'payment', id }, problem, tx);
        }
        await this.audit.record(
          {
            actor: ACTOR,
            action: 'payment.paid',
            profileId: profileId ?? undefined,
            entity: { type: 'payment', id },
            metadata: { amountPaise },
          },
          tx,
        );
        return { id, problem };
      })
      .catch((error: unknown) => {
        // Another run has just recorded the same payment.
        if (isUniqueViolation(error)) return null;
        throw error;
      });
    if (!saved) return;
    if (saved.problem) {
      this.logger.error({ paymentId: saved.id }, `Payment refunded: ${saved.problem}`);
    }
    this.jobs.addSoon('fulfil', saved.id);
  }

  /** The lock makes two payments for the same slot, arriving together, see each other. */
  private async isHoldPaid(
    holdId: string,
    paymentId: string,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    await tx.$queryRaw`
      SELECT "id" FROM "appointment_holds" WHERE "id" = ${holdId}::uuid FOR NO KEY UPDATE`;
    const others = await tx.paymentAttempt.count({
      where: {
        purpose: 'APPOINTMENT',
        targetId: holdId,
        status: 'PAID',
        id: { not: paymentId },
        refunds: { none: {} },
      },
    });
    return others > 0;
  }
}

function targetOf({ purpose, targetId }: PaymentAttempt): PaymentTarget {
  if (purpose === 'BILL') return { type: 'bill', billId: targetId };
  return { type: 'deposit', depositId: targetId };
}
