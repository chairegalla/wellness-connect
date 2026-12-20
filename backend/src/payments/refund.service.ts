import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, RefundStatus } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import { PaymentGateway, type Refund } from '../integrations/ports/payment-gateway.port.js';

/**
 * What was paid for: an appointment or a pharmacy order, by its ID in the hospital system, or a
 * held slot that never became an appointment, by the ID of its `AppointmentHold`. Or one
 * `payment`, by its own ID, whatever it was for.
 */
export interface PaidItem {
  type: 'appointment' | 'appointment_hold' | 'pharmacy_order' | 'payment';
  id: string;
}

const STATUS: Record<Refund['status'], RefundStatus> = {
  pending: 'INITIATED',
  processed: 'PROCESSED',
  failed: 'FAILED',
};

/**
 * Refunds for cancelled bookings and orders, in two steps, so that none is lost if the backend
 * stops halfway: `prepare` before cancelling, then `send` once it is cancelled. Every step can be
 * repeated. The caller's `batch` names the refunds that belong together.
 */
@Injectable()
export class RefundService {
  private readonly logger = new Logger(RefundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gateway: PaymentGateway,
  ) {}

  /** Records a full refund of whatever was paid for this item. No money moves yet. */
  async prepare(
    batch: string,
    item: PaidItem,
    reason: string,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    const payments = await client.paymentAttempt.findMany({
      where: { ...paymentFor(item), status: 'PAID' },
      include: { refunds: { where: { status: { not: 'FAILED' } } } },
    });
    const data = payments
      .map(({ id, amountPaise, refunds }) => ({
        paymentAttemptId: id,
        amountPaise: refunds.reduce((left, refund) => left - refund.amountPaise, amountPaise),
        reason,
        idempotencyKey: `${batch}:${id}`,
      }))
      .filter(({ amountPaise }) => amountPaise > 0);
    await client.refund.createMany({ data, skipDuplicates: true });
  }

  /** Drops prepared refunds of items that turned out not to be cancelled. */
  async discard(batch: string, items: PaidItem[]): Promise<void> {
    if (items.length === 0) return;
    await this.prisma.refund.deleteMany({
      where: { ...unsent(batch), paymentAttempt: { OR: items.map(paymentFor) } },
    });
  }

  /** The batches with this prefix that were prepared before then and never sent. */
  async unsentBatches(prefix: string, before: Date): Promise<string[]> {
    const refunds = await this.prisma.refund.findMany({
      where: {
        idempotencyKey: { startsWith: prefix },
        status: 'INITIATED',
        gatewayRefundId: null,
        createdAt: { lt: before },
      },
    });
    // The rest of the key is the payment's ID.
    const batches = refunds.map(({ idempotencyKey: key }) => key.slice(0, key.lastIndexOf(':')));
    return [...new Set(batches)];
  }

  /** Asks the gateway for every prepared refund, and returns the totals of the whole batch. */
  async send(batch: string): Promise<{ startedPaise: number; failedPaise: number }> {
    const prepared = await this.prisma.refund.findMany({
      where: unsent(batch),
      include: { paymentAttempt: true },
    });
    for (const { id, amountPaise, idempotencyKey, paymentAttempt } of prepared) {
      const sent = await this.gateway
        .createRefund({
          gatewayPaymentId: paymentAttempt.gatewayPaymentId!,
          amountPaise,
          idempotencyKey,
        })
        .catch((error: unknown) => {
          // Anything else may work at the next try.
          if (!(error instanceof PortError) || error.code === 'UNAVAILABLE') throw error;
          this.logger.error({ refundId: id, err: error }, 'Refund refused: staff must handle it');
          return null;
        });
      const status = sent ? STATUS[sent.status] : 'FAILED';
      await this.prisma.$transaction(async (tx) => {
        await tx.refund.update({
          where: { id },
          data: {
            status,
            gatewayRefundId: sent?.refundId,
            processedAt: status === 'PROCESSED' ? new Date() : null,
          },
        });
        await this.audit.record(
          {
            actor: { type: 'SYSTEM', id: 'refunds' },
            action: 'refund.started',
            outcome: status === 'FAILED' ? 'FAILED' : 'SUCCESS',
            entity: { type: 'refund', id },
            metadata: { amountPaise },
          },
          tx,
        );
      });
    }
    const all = await this.prisma.refund.findMany({ where: inBatch(batch) });
    const total = (refunds: typeof all) => refunds.reduce((sum, r) => sum + r.amountPaise, 0);
    return {
      startedPaise: total(all.filter(({ status }) => status !== 'FAILED')),
      failedPaise: total(all.filter(({ status }) => status === 'FAILED')),
    };
  }
}

function paymentFor({ type, id }: PaidItem): Prisma.PaymentAttemptWhereInput {
  if (type === 'payment') return { id };
  if (type === 'appointment') return { purpose: 'APPOINTMENT', appointmentId: id };
  return { purpose: type === 'pharmacy_order' ? 'PHARMACY_ORDER' : 'APPOINTMENT', targetId: id };
}

const inBatch = (batch: string) => ({ idempotencyKey: { startsWith: `${batch}:` } });
const unsent = (batch: string) => ({
  ...inBatch(batch),
  status: 'INITIATED' as const,
  gatewayRefundId: null,
});
