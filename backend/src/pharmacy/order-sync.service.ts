import { Injectable, Logger } from '@nestjs/common';
import { DAY_MS } from '../config/india-time.js';
import { SyncPositionService } from '../database/sync-position.service.js';
import type { PharmacyOrderStatus, Prisma } from '../generated/prisma/client.js';
import {
  PharmacyPort,
  type PharmacyOrder,
  type PharmacyOrderLine,
  type Substitution,
} from '../integrations/ports/pharmacy.port.js';
import {
  currentSubstitution,
  isChangeable,
  type FullOrder,
  type OrderItem,
} from './order-amounts.js';
import { OrderBalanceService } from './order-balance.service.js';

const FEED = 'pharmacy-orders';
/** How long the patient has to answer a substitute, or to decide about an order on hold. */
const ANSWER_MS = DAY_MS;

const STATUS: Record<PharmacyOrder['status'], PharmacyOrderStatus> = {
  placed: 'PLACED',
  'on-hold': 'ON_HOLD',
  verified: 'VERIFIED',
  packed: 'PACKED',
  'ready-for-pickup': 'READY_FOR_PICKUP',
  'out-for-delivery': 'OUT_FOR_DELIVERY',
  delivered: 'DELIVERED',
  cancelled: 'CANCELLED',
};

/** Brings our orders in line with what the pharmacy says about them. Safe to repeat. */
@Injectable()
export class OrderSyncService {
  private readonly logger = new Logger(OrderSyncService.name);

  constructor(
    private readonly positions: SyncPositionService,
    private readonly pharmacy: PharmacyPort,
    private readonly balance: OrderBalanceService,
  ) {}

  /** Follows what is new at the pharmacy. If one fails, the next run starts here again. */
  async sync(): Promise<void> {
    await this.positions.advance(FEED, async (since) => {
      let failed = 0;
      for (const order of await this.pharmacy.listOrderChanges(since.toISOString())) {
        try {
          await this.apply(order);
        } catch (error) {
          failed += 1;
          this.logger.error({ err: error, orderId: order.reference }, 'Order not updated');
        }
      }
      if (failed > 0) throw new Error(`${failed} pharmacy orders could not be updated`);
    });
  }

  /** Does nothing for an order that is over, or with news that is older than what we have. */
  async apply(news: PharmacyOrder): Promise<void> {
    await this.balance.change(news.reference, async (order, tx) => {
      const { id, pharmacyUpdatedAt, status: before } = order;
      const updatedAt = new Date(news.updatedAt);
      if (before === 'CANCELLED' || before === 'DELIVERED') return;
      if (pharmacyUpdatedAt && updatedAt < pharmacyUpdatedAt) return;

      const status = STATUS[news.status];
      let isRejected = false;
      for (const item of order.items) {
        const line = news.items.find(({ medicineId }) => medicineId === item.medicineId);
        if (!line) continue;
        if (item.status === 'ACTIVE' && line.status === 'rejected') isRejected = true;
        await this.applyLine(id, item, line, isChangeable(status), tx);
      }
      const isOnHold = status === 'ON_HOLD';
      const isNewHold = isOnHold && (before !== 'ON_HOLD' || isRejected);
      await tx.pharmacyOrder.update({
        where: { id },
        data: {
          status,
          hisOrderId: news.orderId,
          pharmacyUpdatedAt: updatedAt,
          pharmacyMessage: news.message ?? null,
          pickupCode: news.pickupCode ?? null,
          answerBy: isNewHold ? new Date(Date.now() + ANSWER_MS) : isOnHold ? undefined : null,
          cancelReason: cancelReason(order, news),
        },
      });
    });
  }

  private async applyLine(
    orderId: string,
    item: OrderItem,
    line: PharmacyOrderLine,
    isOpen: boolean,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const { medicineId } = item;
    if (item.status === 'ACTIVE' && line.status !== 'active') {
      await tx.pharmacyOrderItem.update({
        where: { orderId_medicineId: { orderId, medicineId } },
        data: { status: line.status === 'rejected' ? 'REJECTED' : 'REMOVED' },
      });
    }
    const isActive = isOpen && item.status === 'ACTIVE' && line.status === 'active';
    const current = currentSubstitution(item);
    const offer = line.substitution;
    const isKnown = item.substitutions.some(({ hisId }) => hisId === offer?.substitutionId);
    const isNew =
      isActive && offer?.status === 'proposed' && !isKnown && this.isFit(orderId, item, offer);
    // One that has taken the item's place stays, until the pharmacist proposes another.
    const isGone =
      current !== undefined &&
      current.status !== 'ACCEPTED' &&
      (!isActive || offer?.substitutionId !== current.hisId);
    if (current && (isNew || isGone)) {
      await tx.pharmacySubstitution.update({
        where: { id: current.id },
        data: { status: 'WITHDRAWN' },
      });
    }
    if (!isNew) return;
    const { medicine, proposedAt, substitutionId } = offer;
    await tx.pharmacySubstitution.create({
      data: {
        orderId,
        itemMedicineId: medicineId,
        hisId: substitutionId,
        medicineId: medicine.medicineId,
        name: medicine.name,
        packSize: medicine.packSize,
        unitPricePaise: medicine.pricePaise,
        answerBy: new Date(Date.parse(proposedAt) + ANSWER_MS),
      },
    });
  }

  /** Patients are only ever asked about the same medicine in the same strength. */
  private isFit(
    orderId: string,
    item: OrderItem,
    { medicine, substitutionId }: Substitution,
  ): boolean {
    const isSame = (['genericName', 'form', 'strength'] as const).every(
      (key) => medicine[key].toLowerCase() === item[key].toLowerCase(),
    );
    if (!isSame) {
      this.logger.error(
        { orderId, substitutionId },
        'Substitute of another composition ignored: the pharmacy must take it back',
      );
    }
    return isSame;
  }
}

function cancelReason(order: FullOrder, news: PharmacyOrder) {
  // Set already if the patient asked for it. Once the order is packed, that was in vain.
  if (news.status !== 'cancelled') return isChangeable(STATUS[news.status]) ? undefined : null;
  if (order.cancelReason) return order.cancelReason;
  const isEmpty = !news.items.some(({ status }) => status === 'active');
  return isEmpty ? ('NOTHING_LEFT' as const) : ('PHARMACY' as const);
}
