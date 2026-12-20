import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import { currentSubstitution } from './order-amounts.js';
import { OrderBalanceService } from './order-balance.service.js';
import { OrderDeskService } from './order-desk.service.js';

/** An answer that was given in the last second may still be on its way to the pharmacy. */
const GRACE_MS = 60_000;

interface Step {
  orderId: string;
  end: () => Promise<void>;
}

/** Ends what patients have not paid or answered in time. Safe to repeat. */
@Injectable()
export class OrderTimeoutService {
  private readonly logger = new Logger(OrderTimeoutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly balance: OrderBalanceService,
    private readonly desk: OrderDeskService,
  ) {}

  /** One that fails does not hold up the others, and is tried again in the next run. */
  async endOverdue(): Promise<void> {
    let failed = 0;
    for (const { orderId, end } of await this.overdue()) {
      try {
        await end();
      } catch (error) {
        failed += 1;
        this.logger.error({ err: error, orderId }, 'Overdue order not ended');
      }
    }
    if (failed > 0) throw new Error(`${failed} overdue orders could not be ended`);
  }

  private async overdue(): Promise<Step[]> {
    const now = new Date();
    const unpaid = await this.prisma.pharmacyOrder.findMany({
      where: { status: 'AWAITING_PAYMENT', answerBy: { lte: now } },
    });
    const unanswered = await this.prisma.pharmacySubstitution.findMany({
      where: { status: { in: ['PROPOSED', 'APPROVED'] }, answerBy: { lte: now } },
    });
    const undecided = await this.prisma.pharmacyOrder.findMany({
      where: { status: 'ON_HOLD', answerBy: { lte: new Date(now.getTime() - GRACE_MS) } },
    });
    return [
      ...unpaid.map(({ id: orderId }) => ({ orderId, end: () => this.giveUp(orderId) })),
      ...unanswered.map(({ id, orderId }) => ({ orderId, end: () => this.decline(orderId, id) })),
      ...undecided.map(({ id: orderId }) => ({ orderId, end: () => this.cancel(orderId) })),
    ];
  }

  /** The pharmacy never had this one. Money that arrives later all the same is sent back. */
  private async giveUp(orderId: string): Promise<void> {
    await this.balance.change(orderId, async ({ status, profileId }, tx) => {
      if (status !== 'AWAITING_PAYMENT' || (await this.isBeingPaid(orderId, tx))) return;
      await tx.pharmacyOrder.update({
        where: { id: orderId },
        data: { status: 'CANCELLED', cancelReason: 'NOT_PAID' },
      });
      await this.record('pharmacy_order.cancelled', orderId, profileId, tx);
    });
  }

  /** No answer means no, and so does a yes whose difference was not paid. */
  private async decline(orderId: string, substitutionId: string): Promise<void> {
    await this.balance.change(orderId, async ({ items, profileId }, tx) => {
      const item = items.find((one) => currentSubstitution(one)?.id === substitutionId);
      const status = item && currentSubstitution(item)?.status;
      if (!item || status === 'ACCEPTED') return;
      if (status === 'APPROVED' && (await this.isBeingPaid(orderId, tx))) return;
      await tx.pharmacySubstitution.update({
        where: { id: substitutionId },
        data: { status: 'DECLINED', answeredAt: null },
      });
      await tx.pharmacyOrderItem.update({
        where: { orderId_medicineId: { orderId, medicineId: item.medicineId } },
        data: { status: 'REMOVED' },
      });
      await this.record('pharmacy_substitution.expired', orderId, profileId, tx);
    });
  }

  private async cancel(orderId: string): Promise<void> {
    await this.desk.cancel(orderId, 'NO_ANSWER').catch((error: unknown) => {
      // The pharmacy has gone on with it after all.
      if (!(error instanceof PortError) || error.code !== 'CONFLICT') throw error;
    });
  }

  /** The bank is still working on a payment, or it has just arrived. */
  private async isBeingPaid(orderId: string, tx: Prisma.TransactionClient): Promise<boolean> {
    const payments = await tx.paymentAttempt.count({
      where: {
        purpose: 'PHARMACY_ORDER',
        targetId: orderId,
        OR: [{ status: 'PENDING' }, { status: 'PAID', outcome: null }],
      },
    });
    return payments > 0;
  }

  private record(
    action: `${string}.${string}`,
    orderId: string,
    profileId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const actor = { type: 'SYSTEM' as const, id: 'pharmacy' };
    const entity = { type: 'pharmacy_order', id: orderId };
    return this.audit.record({ actor, action, profileId, entity }, tx);
  }
}
