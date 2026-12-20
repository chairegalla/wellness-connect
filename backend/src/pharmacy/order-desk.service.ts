import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { PharmacyCancelReason } from '../generated/prisma/client.js';
import { PortError, type DocumentFile } from '../integrations/ports/common.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import { PharmacyPort, type PharmacyOrder } from '../integrations/ports/pharmacy.port.js';
import { RefundService } from '../payments/refund.service.js';
import { isChangeable, WITH_ITEMS } from './order-amounts.js';
import { OrderBalanceService, REFUND_PREFIX, refundBatch } from './order-balance.service.js';
import { OrderSyncService } from './order-sync.service.js';
import { PharmacyJobs } from './pharmacy-jobs.js';

/** Long enough for a step that is still running to have finished. */
const STUCK_AFTER_MS = 60_000;

const REASONS: Partial<Record<PharmacyCancelReason, string>> = {
  PATIENT: 'Cancelled by the patient',
  NO_ANSWER: 'The patient did not decide in time',
};

/** Talks to the pharmacy about orders: sends them, and cancels them. Every step can be repeated. */
@Injectable()
export class OrderDeskService {
  private readonly logger = new Logger(OrderDeskService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: FileStorage,
    private readonly pharmacy: PharmacyPort,
    private readonly refunds: RefundService,
    private readonly balance: OrderBalanceService,
    private readonly news: OrderSyncService,
    private readonly jobs: PharmacyJobs,
  ) {}

  /** Does whatever is still to be done for an order. */
  async advance(orderId: string): Promise<void> {
    // First, so that a pharmacy that does not answer cannot hold up money.
    await this.refunds.send(refundBatch(orderId));
    await this.submit(orderId);
    await this.sendAnswers(orderId);
    await this.refunds.send(refundBatch(orderId));
  }

  /** Starts the steps that were missed. */
  async sweep(): Promise<void> {
    const before = new Date(Date.now() - STUCK_AFTER_MS);
    const orders = await this.prisma.pharmacyOrder.findMany({
      where: { status: 'PLACED', hisOrderId: null, updatedAt: { lt: before } },
      select: { id: true },
    });
    const answers = await this.prisma.pharmacySubstitution.findMany({
      where: { status: { in: ['ACCEPTED', 'DECLINED'] }, sentAt: null },
      select: { orderId: true },
    });
    const refunds = await this.refunds.unsentBatches(REFUND_PREFIX, before);
    const ids = [
      ...orders.map(({ id }) => id),
      ...answers.map(({ orderId }) => orderId),
      ...refunds.map((batch) => batch.split(':')[1]!),
    ];
    for (const id of new Set(ids)) await this.jobs.add(id);
  }

  /**
   * Cancels an order, and refunds all that was paid. The pharmacy alone decides whether one that it
   * has can still be cancelled. Throws a `PortError` with `CONFLICT` if not.
   */
  async cancel(orderId: string, reason: PharmacyCancelReason): Promise<void> {
    const changed = await this.balance.change(orderId, async (order, tx) => {
      if (order.status === 'CANCELLED') return 'done';
      if (order.sentAt && !isChangeable(order.status)) throw tooLate(orderId);
      const isSent = order.sentAt !== null;
      await tx.pharmacyOrder.update({
        where: { id: orderId },
        // The reason also counts if the pharmacy does not answer now, and reports it later.
        data: { cancelReason: reason, ...(!isSent && { status: 'CANCELLED' }) },
      });
      return isSent ? 'ask' : 'done';
    });
    if (changed?.result !== 'ask') return;
    // The pharmacy may have it although its answer got lost. Sending it again tells.
    if (!changed.order.hisOrderId) await this.submit(orderId);
    const { status, hisOrderId } = await this.prisma.pharmacyOrder.findUniqueOrThrow({
      where: { id: orderId },
    });
    if (status === 'CANCELLED') return;
    const news = await this.pharmacy
      .cancelOrder(hisOrderId!, REASONS[reason] ?? 'Cancelled')
      .catch((error: unknown) => this.readAfterConflict(hisOrderId!, error));
    await this.news.apply(news);
    if (news.status !== 'cancelled') throw tooLate(orderId);
  }

  /** Goes on without the items that the pharmacist rejected. */
  async resume(hisOrderId: string): Promise<void> {
    const news = await this.pharmacy
      .resumeOrder(hisOrderId)
      .catch((error: unknown) => this.readAfterConflict(hisOrderId, error));
    await this.news.apply(news);
  }

  /** Sends a paid order to the pharmacy, which knows by our ID if it gets the same one twice. */
  private async submit(orderId: string): Promise<void> {
    const order = await this.prisma.pharmacyOrder.findFirst({
      where: { id: orderId, status: 'PLACED', hisOrderId: null },
      include: { ...WITH_ITEMS, profile: { select: { hisPatientId: true } } },
    });
    if (!order) return;
    const { deliveryAddress, pincode, uploadIds } = order;
    const prescriptionFiles = await this.prescriptionFiles(uploadIds);
    // From here on, the patient cannot cancel it without the pharmacy.
    const { count } = await this.prisma.pharmacyOrder.updateMany({
      where: { id: orderId, status: 'PLACED', hisOrderId: null },
      data: { sentAt: order.sentAt ?? new Date() },
    });
    if (count === 0) return;
    const news = await this.pharmacy
      .placeOrder({
        reference: orderId,
        patientId: order.profile.hisPatientId,
        branchId: order.branchId,
        items: order.items.map(({ medicineId, quantity }) => ({ medicineId, quantity })),
        fulfilment: order.fulfilment === 'DELIVERY' ? 'delivery' : 'pickup',
        ...(deliveryAddress && { deliveryAddress: `${deliveryAddress}, ${pincode}` }),
        prescriptionIds: order.prescriptionIds,
        prescriptionFiles,
      })
      .catch((error: unknown) => {
        // Anything else may work at the next try.
        if (!(error instanceof PortError) || error.code === 'UNAVAILABLE') throw error;
        this.logger.error({ orderId, err: error }, 'The pharmacy refused an order');
        return null;
      });
    if (news) return this.news.apply(news);
    await this.balance.change(orderId, async ({ status, hisOrderId, cancelReason }, tx) => {
      if (status !== 'PLACED' || hisOrderId) return;
      await tx.pharmacyOrder.update({
        where: { id: orderId },
        data: { status: 'CANCELLED', cancelReason: cancelReason ?? 'PHARMACY' },
      });
    });
  }

  private async prescriptionFiles(uploadIds: string[]): Promise<DocumentFile[]> {
    const uploads = await this.prisma.prescriptionUpload.findMany({
      where: { id: { in: uploadIds } },
      orderBy: { createdAt: 'asc' },
    });
    const files: DocumentFile[] = [];
    for (const { fileKey } of uploads) files.push(await this.storage.read(fileKey));
    return files;
  }

  /** Tells the pharmacy which substitutes the patient wants. */
  private async sendAnswers(orderId: string): Promise<void> {
    const answers = await this.prisma.pharmacySubstitution.findMany({
      where: { orderId, status: { in: ['ACCEPTED', 'DECLINED'] }, sentAt: null },
      include: { item: { select: { order: { select: { hisOrderId: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    for (const { id, hisId, status, item } of answers) {
      const hisOrderId = item.order.hisOrderId!;
      const isApproved = status === 'ACCEPTED';
      const news = await this.pharmacy
        .answerSubstitution(hisOrderId, hisId, isApproved)
        .catch(async (error: unknown) => {
          const current = await this.readAfterConflict(hisOrderId, error);
          this.logger.error({ orderId }, 'The answer about a substitute came too late');
          return current;
        });
      const line = news.items.find(({ substitution }) => substitution?.substitutionId === hisId);
      // Taken back by the pharmacy, so the item has its own price again.
      const isLost = isApproved && line?.substitution?.status !== 'approved';
      await this.balance.change(orderId, async (_order, tx) => {
        await tx.pharmacySubstitution.update({
          where: { id },
          data: { sentAt: new Date(), ...(isLost && { status: 'WITHDRAWN' }) },
        });
      });
      await this.news.apply(news);
    }
  }

  /** A refusal means that the order has changed there, so what it says now is news. */
  private async readAfterConflict(hisOrderId: string, error: unknown): Promise<PharmacyOrder> {
    if (!(error instanceof PortError) || error.code !== 'CONFLICT') throw error;
    const order = await this.pharmacy.getOrder(hisOrderId);
    if (!order) throw error;
    return order;
  }
}

const tooLate = (orderId: string) =>
  new PortError('CONFLICT', `Order ${orderId} can no longer be cancelled`);
