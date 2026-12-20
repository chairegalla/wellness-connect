import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import { PaymentNoticeService } from './payment-notice.service.js';
import { formatRupees } from './rupees.js';

/** Follows refunds that the gateway has accepted until the money is back with the patient. */
@Injectable()
export class RefundStatusService {
  private readonly logger = new Logger(RefundStatusService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gateway: PaymentGateway,
    private readonly notices: PaymentNoticeService,
  ) {}

  /** Reads the refund at the gateway, and tells the patient how it ended. Safe to repeat. */
  async check(refundId: string): Promise<void> {
    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId, status: 'INITIATED' },
      include: { paymentAttempt: true },
    });
    if (!refund?.gatewayRefundId) return;
    const current = await this.gateway.getRefund(refund.gatewayRefundId);
    if (!current || current.status === 'pending') return;
    const isDone = current.status === 'processed';
    if (!isDone) this.logger.error({ refundId }, 'Refund failed: staff must handle it');

    const { paymentAttempt, amountPaise } = refund;
    const amount = formatRupees(amountPaise);
    const messages = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.refund.updateMany({
        where: { id: refundId, status: 'INITIATED' },
        data: isDone ? { status: 'PROCESSED', processedAt: new Date() } : { status: 'FAILED' },
      });
      if (count === 0) return [];
      await this.audit.record(
        {
          actor: { type: 'SYSTEM', id: 'refunds' },
          action: isDone ? 'refund.processed' : 'refund.failed',
          outcome: isDone ? 'SUCCESS' : 'FAILED',
          profileId: paymentAttempt.profileId ?? undefined,
          entity: { type: 'refund', id: refundId },
          metadata: { amountPaise },
        },
        tx,
      );
      const message = isDone
        ? { title: 'Refund completed', body: `${amount} has been sent back to you.` }
        : {
            title: 'Refund delayed',
            body: `${amount} could not be sent back. Please contact the branch.`,
          };
      return this.notices.addToInbox(paymentAttempt, message, tx);
    });
    await this.notices.push(messages);
  }
}
