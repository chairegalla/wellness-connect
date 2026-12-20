import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type {
  PharmacyCancelReason,
  PharmacyItemStatus,
  PharmacyOrderStatus,
  PharmacySubstitution,
} from '../generated/prisma/client.js';
import { PharmacyPort } from '../integrations/ports/pharmacy.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import {
  amountOf,
  currentSubstitution,
  differenceOf,
  dueOf,
  isChangeable,
  totalOf,
  type FullOrder,
  type OrderItem,
} from './order-amounts.js';

const STATUS = {
  AWAITING_PAYMENT: 'awaiting-payment',
  PLACED: 'placed',
  ON_HOLD: 'on-hold',
  VERIFIED: 'verified',
  PACKED: 'packed',
  READY_FOR_PICKUP: 'ready-for-pickup',
  OUT_FOR_DELIVERY: 'out-for-delivery',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
} as const satisfies Record<PharmacyOrderStatus, string>;
const CANCEL_REASON = {
  PATIENT: 'patient',
  PHARMACY: 'pharmacy',
  NOT_PAID: 'not-paid',
  NO_ANSWER: 'no-answer',
  NOTHING_LEFT: 'nothing-left',
} as const satisfies Record<PharmacyCancelReason, string>;
const ITEM_STATUS = {
  ACTIVE: 'active',
  REJECTED: 'rejected',
  REMOVED: 'removed',
} as const satisfies Record<PharmacyItemStatus, string>;
const SUBSTITUTE_STATUS = {
  PROPOSED: 'proposed',
  APPROVED: 'awaiting-payment',
  ACCEPTED: 'accepted',
  DECLINED: 'declined',
  WITHDRAWN: 'withdrawn',
} as const satisfies Record<PharmacySubstitution['status'], string>;

export type OrderDetails = Awaited<ReturnType<OrderViewService['describe']>>[number];

export const orderStatusName = (status: PharmacyOrderStatus) => STATUS[status];

/** Orders as the app sees them, with what was paid for them. */
@Injectable()
export class OrderViewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingPort,
    private readonly pharmacy: PharmacyPort,
  ) {}

  async describe(orders: FullOrder[]) {
    if (orders.length === 0) return [];
    const [payments, branches, pharmacies] = await Promise.all([
      this.prisma.paymentAttempt.findMany({
        where: {
          purpose: 'PHARMACY_ORDER',
          targetId: { in: orders.map(({ id }) => id) },
          status: { not: 'FAILED' },
        },
        include: { refunds: true },
      }),
      this.scheduling.listBranches(),
      this.pharmacy.listPharmacies(),
    ]);
    return orders.map((order) => {
      const own = payments.filter(({ targetId }) => targetId === order.id);
      const paid = own.filter(({ status }) => status === 'PAID');
      const paidPaise = sum(paid);
      const refundedPaise = sum(paid.flatMap(({ refunds }) => refunds));
      const isBeingPaid = own.find(({ status, outcome }) => status === 'PENDING' || !outcome);
      const branch = branches.find(({ branchId }) => branchId === order.branchId);
      const pharmacy = pharmacies.find(({ branchId }) => branchId === order.branchId);
      const { status, fulfilment, deliveryAddress, pincode } = order;
      const isActive = order.items.some((item) => item.status === 'ACTIVE');
      return {
        orderId: order.id,
        status: STATUS[status],
        branch: branch
          ? {
              branchId: branch.branchId,
              name: branch.name,
              city: branch.city,
              address: branch.address,
            }
          : null,
        pharmacyPhone: pharmacy?.phone ?? null,
        fulfilment: fulfilment === 'DELIVERY' ? ('delivery' as const) : ('pickup' as const),
        delivery: deliveryAddress && pincode ? { address: deliveryAddress, pincode } : null,
        items: order.items.map(itemView),
        deliveryFeePaise: order.deliveryFeePaise,
        totalPaise: totalOf(order),
        paidPaise,
        refundedPaise,
        duePaise: dueOf(order, paidPaise - refundedPaise),
        paymentInProgressId: isBeingPaid?.id ?? null,
        answerBy: order.answerBy?.toISOString() ?? null,
        message: order.pharmacyMessage,
        canResume: status === 'ON_HOLD' && isActive,
        canCancel: status === 'AWAITING_PAYMENT' || isChangeable(status),
        cancelReason:
          status === 'CANCELLED' && order.cancelReason ? CANCEL_REASON[order.cancelReason] : null,
        pickupCode: status === 'READY_FOR_PICKUP' ? order.pickupCode : null,
        needsOriginalPrescription: order.items.some(
          (item) => item.needsOriginal && item.status === 'ACTIVE',
        ),
        prescriptionIds: order.prescriptionIds,
        uploadIds: order.uploadIds,
        createdAt: order.createdAt.toISOString(),
        placedAt: order.placedAt?.toISOString() ?? null,
        updatedAt: order.updatedAt.toISOString(),
      };
    });
  }
}

function itemView(item: OrderItem) {
  // Or the last one, to show why an item was taken out.
  const substitution = currentSubstitution(item) ?? item.substitutions.at(-1);
  return {
    medicineId: item.medicineId,
    name: item.name,
    strength: item.strength,
    packSize: item.packSize,
    quantity: item.quantity,
    unitPricePaise: item.unitPricePaise,
    amountPaise: amountOf(item),
    prescriptionRequired: item.prescriptionRequired,
    status: ITEM_STATUS[item.status],
    substitute: substitution
      ? {
          substitutionId: substitution.id,
          name: substitution.name,
          packSize: substitution.packSize,
          unitPricePaise: substitution.unitPricePaise,
          differencePaise: differenceOf(item, substitution),
          status: SUBSTITUTE_STATUS[substitution.status],
          answerBy: substitution.answerBy.toISOString(),
        }
      : null,
  };
}

const sum = (amounts: { amountPaise: number }[]) =>
  amounts.reduce((total, { amountPaise }) => total + amountPaise, 0);
