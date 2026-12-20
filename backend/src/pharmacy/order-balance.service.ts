import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { PaymentAttempt, Prisma } from '../generated/prisma/client.js';
import type { NewNotification } from '../notifications/notification.service.js';
import { RefundService } from '../payments/refund.service.js';
import {
  currentSubstitution,
  differenceOf,
  dueOf,
  isChangeable,
  totalOf,
  WITH_ITEMS,
  type FullOrder,
} from './order-amounts.js';
import { OrderNoticeService } from './order-notice.service.js';
import { PharmacyJobs } from './pharmacy-jobs.js';

export const REFUND_PREFIX = 'pharmacy:';
const REASON = 'The order costs less than what was paid';
const itemOf = (orderId: string) => ({ type: 'pharmacy_order' as const, id: orderId });
/** Covers every refund of the order. */
export const refundBatch = (orderId: string) => REFUND_PREFIX + orderId;

/**
 * Changes orders, and keeps the money in line with them. After each change it compares what the
 * hospital has of the patient's money with what the order costs now: enough money places a new
 * order or accepts a substitute, and what is too much is refunded. Nothing else refunds an order, so
 * a step that runs twice finds nothing left to refund.
 */
@Injectable()
export class OrderBalanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: RefundService,
    private readonly notices: OrderNoticeService,
    private readonly jobs: PharmacyJobs,
  ) {}

  /**
   * Runs `act` while nobody else can change the order, and then tells the patient what is new. Do
   * not ask the pharmacy in there. Returns null if there is no such order.
   */
  async change<T>(
    orderId: string,
    act: (order: FullOrder, tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<{ result: T; order: FullOrder } | null> {
    const found = await this.prisma.pharmacyOrder.findUnique({ where: { id: orderId } });
    if (!found) return null;
    const branchName = await this.notices.branchName(found.branchId);
    const changed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "pharmacy_orders" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
      const before = await read(orderId, tx);
      if (!before) return null;
      const result = await act(before, tx);
      await this.balance(orderId, tx);
      const order = (await read(orderId, tx))!;
      const messages = await this.notices.addToInboxes(before, order, branchName, tx);
      return { result, order, messages, hasWork: await this.hasWork(order, tx) };
    });
    if (!changed) return null;
    if (changed.hasWork) this.jobs.addSoon(orderId);
    await this.push(changed.messages);
    return { result: changed.result, order: changed.order };
  }

  /** What can be paid for this order right now. Throws if there is no such order, or it is over. */
  async due(
    profileId: string,
    orderId: string,
  ): Promise<{ branchId: string; duePaise: number; payBy: Date | null }> {
    const order = z.uuid().safeParse(orderId).success
      ? await this.prisma.pharmacyOrder.findUnique({
          where: { id: orderId, profileId },
          include: WITH_ITEMS,
        })
      : null;
    if (!order) throw orderNotFound();
    const { branchId, status, answerBy } = order;
    const isNew = status === 'AWAITING_PAYMENT';
    if (status === 'CANCELLED' || (isNew && answerBy! <= new Date())) throw notPayable();
    const held = await this.prisma.$transaction((tx) =>
      this.refunds.heldPaise(itemOf(orderId), tx),
    );
    const duePaise = dueOf(order, held);
    if (isNew || duePaise === 0) return { branchId, duePaise, payBy: isNew ? answerBy : null };
    const deadlines = order.items.flatMap((item) => {
      const substitution = currentSubstitution(item);
      return substitution?.status === 'APPROVED' ? [substitution.answerBy.getTime()] : [];
    });
    const payBy = new Date(Math.min(...deadlines));
    if (payBy <= new Date()) throw notPayable();
    return { branchId, duePaise, payBy };
  }

  /** Puts a payment to its use, or sends back what is not needed of it. Safe to repeat. */
  async use({ id, targetId }: PaymentAttempt): Promise<'RECORDED' | 'REFUNDED'> {
    const batch = refundBatch(targetId);
    if (!(await this.change(targetId, async () => undefined))) {
      // The patient's data has been erased in the meantime.
      const reason = 'There is no such order any more';
      await this.refunds.prepare(`${batch}:erased`, { type: 'payment', id }, reason);
    }
    await this.refunds.send(batch);
    const { amountPaise, refunds } = await this.prisma.paymentAttempt.findUniqueOrThrow({
      where: { id },
      include: { refunds: true },
    });
    const refunded = refunds.reduce((sum, refund) => sum + refund.amountPaise, 0);
    return refunded >= amountPaise ? 'REFUNDED' : 'RECORDED';
  }

  /** See the class. Call it only while the order is locked. */
  private async balance(orderId: string, tx: Prisma.TransactionClient): Promise<void> {
    const held = await this.refunds.heldPaise(itemOf(orderId), tx);
    let order = (await read(orderId, tx))!;
    if (order.status === 'AWAITING_PAYMENT') {
      if (held < totalOf(order)) return;
      const data = { status: 'PLACED' as const, placedAt: new Date(), answerBy: null };
      order = await tx.pharmacyOrder.update({
        where: { id: orderId },
        data,
        include: WITH_ITEMS,
      });
    }
    for (const { id, differencePaise } of approved(order)) {
      // One that costs less needs no money.
      if (differencePaise > 0 && totalOf(order) + differencePaise > held) continue;
      await tx.pharmacySubstitution.update({ where: { id }, data: { status: 'ACCEPTED' } });
      order = (await read(orderId, tx))!;
    }
    const total = totalOf(order);
    if (held <= total) return;
    const batch = `${refundBatch(orderId)}:${randomUUID()}`;
    await this.refunds.prepareExcess(batch, itemOf(orderId), total, REASON, tx);
  }

  /** Whether the pharmacy or the payment gateway still has to hear about something. */
  private async hasWork(order: FullOrder, tx: Prisma.TransactionClient): Promise<boolean> {
    if (order.status === 'PLACED' && !order.hisOrderId) return true;
    const isAnswered = order.items.some(({ substitutions }) =>
      substitutions.some(
        ({ status, sentAt }) => !sentAt && ['ACCEPTED', 'DECLINED'].includes(status),
      ),
    );
    if (isAnswered) return true;
    const unsent = await tx.refund.count({
      where: {
        idempotencyKey: { startsWith: `${refundBatch(order.id)}:` },
        status: 'INITIATED',
        gatewayRefundId: null,
      },
    });
    return unsent > 0;
  }

  private async push(messages: NewNotification[]): Promise<void> {
    if (messages.length > 0) await this.notices.push(messages);
  }
}

const read = (id: string, tx: Prisma.TransactionClient) =>
  tx.pharmacyOrder.findUnique({ where: { id }, include: WITH_ITEMS });

/** The substitutes that the patient wants, but has not paid the difference for, in that order. */
function approved(order: FullOrder): { id: string; differencePaise: number }[] {
  if (!isChangeable(order.status)) return [];
  return order.items
    .flatMap((item) => {
      const substitution = currentSubstitution(item);
      if (item.status !== 'ACTIVE' || substitution?.status !== 'APPROVED') return [];
      const { id, answeredAt } = substitution;
      return [{ id, differencePaise: differenceOf(item, substitution), answeredAt: answeredAt! }];
    })
    .sort((a, b) => a.answeredAt.getTime() - b.answeredAt.getTime());
}

export function orderNotFound() {
  return apiError(HttpStatus.NOT_FOUND, 'ORDER_NOT_FOUND', 'This order was not found.');
}

function notPayable() {
  return apiError(
    HttpStatus.CONFLICT,
    'ORDER_NOT_PAYABLE',
    'This order can no longer be paid. Please order again.',
  );
}
