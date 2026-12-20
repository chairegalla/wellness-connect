import { HttpStatus, Injectable } from '@nestjs/common';
import { AppConfigService } from '../app-config/app-config.service.js';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { isUniqueViolation } from '../database/errors.js';
import { PrismaService } from '../database/prisma.service.js';
import type { PharmacyOrderStatus, Prisma } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import { RecordsPort } from '../integrations/ports/records.port.js';
import { RecordAccessService, type Viewer } from '../records/record-access.service.js';
import { CartService, requireNoProblems, type Cart, type PricedCart } from './cart.service.js';
import { currentSubstitution, isChangeable, WITH_ITEMS } from './order-amounts.js';
import { OrderBalanceService, orderNotFound } from './order-balance.service.js';
import { OrderDeskService } from './order-desk.service.js';
import { OrderViewService, type OrderDetails } from './order-view.service.js';
import { PrescriptionUploadService } from './prescription-upload.service.js';

/** How long a new order waits for its payment. Its prices and stock can change after that. */
const PAY_WITHIN_MS = 60 * 60_000;
const PAST_LENGTH = 50;
const OVER: PharmacyOrderStatus[] = ['DELIVERED', 'CANCELLED'];

export interface NewOrder extends Cart {
  /** Chosen by the phone, so that a request whose answer was lost can be sent again. */
  id: string;
  /** Put what cannot be delivered into a pickup order of its own, with this ID. */
  pickupOrderId?: string;
  deliveryAddress?: string;
  prescriptionIds: string[];
  uploadIds: string[];
}

interface OrderPart {
  id: string;
  cart: Cart;
}

/** The orders of a person. Every account linked to the person sees and changes the same ones. */
@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: AppConfigService,
    private readonly records: RecordsPort,
    private readonly access: RecordAccessService,
    private readonly carts: CartService,
    private readonly uploads: PrescriptionUploadService,
    private readonly balance: OrderBalanceService,
    private readonly desk: OrderDeskService,
    private readonly views: OrderViewService,
  ) {}

  async list(viewer: Viewer): Promise<{ open: OrderDetails[]; past: OrderDetails[] }> {
    const { profileId } = viewer;
    const find = (status: Prisma.PharmacyOrderWhereInput['status'], take?: number) =>
      this.prisma.pharmacyOrder.findMany({
        where: { profileId, status },
        include: WITH_ITEMS,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take,
      });
    const [open, past] = await Promise.all([
      find({ notIn: OVER }),
      find({ in: OVER }, PAST_LENGTH),
    ]);
    const views = await this.views.describe([...open, ...past]);
    await this.access.log(viewer, 'pharmacy_order.listed');
    return { open: views.slice(0, open.length), past: views.slice(open.length) };
  }

  async get(viewer: Viewer, orderId: string): Promise<OrderDetails> {
    const order = await this.read(viewer, orderId);
    await this.access.log(viewer, 'pharmacy_order.viewed', orderId);
    return order;
  }

  /** Saves the order, or both parts of it. The pharmacy gets each of them once it is paid. */
  async place(viewer: Viewer, request: NewOrder): Promise<OrderDetails[]> {
    const ids = [request.id, ...(request.pickupOrderId ? [request.pickupOrderId] : [])];
    const known = await this.placed(viewer, ids);
    if (known) return known;
    if (!this.config.isOn('pharmacy')) {
      throw apiError(
        HttpStatus.CONFLICT,
        'PHARMACY_CLOSED',
        'The pharmacy takes no orders in the app right now.',
      );
    }
    const parts = await this.split(request);
    const priced: { id: string; cart: Cart; price: PricedCart }[] = [];
    for (const part of parts) {
      const price = await this.carts.price(part.cart);
      requireNoProblems(price.quote);
      priced.push({ ...part, price });
    }
    await this.requirePrescription(
      viewer,
      request,
      priced.map(({ price }) => price),
    );
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.uploads.use(viewer.profileId, request.uploadIds, tx);
        for (const { id, cart, price } of priced) {
          await tx.pharmacyOrder.create({
            data: toRow(viewer.profileId, id, cart, price, request),
          });
          await this.record(viewer, 'pharmacy_order.created', id, tx);
        }
      });
    } catch (error) {
      // Another try was faster.
      if (!isUniqueViolation(error)) throw error;
    }
    const saved = await this.placed(viewer, ids);
    if (!saved) throw idUsed();
    return saved;
  }

  /** Cancels it with a full refund, as long as it is not packed. Safe to repeat. */
  async cancel(viewer: Viewer, orderId: string): Promise<OrderDetails> {
    const { status, pharmacyPhone } = await this.read(viewer, orderId);
    if (status !== 'cancelled') {
      await this.desk.cancel(orderId, 'PATIENT').catch((error: unknown) => {
        if (!(error instanceof PortError) || error.code !== 'CONFLICT') throw error;
        throw apiError(
          HttpStatus.CONFLICT,
          'ORDER_PACKED',
          'This order is already packed. Please call the pharmacy.',
          { pharmacyPhone },
        );
      });
      await this.record(viewer, 'pharmacy_order.cancelled', orderId);
    }
    return this.read(viewer, orderId);
  }

  /** Goes on without the items whose prescription was rejected. Safe to repeat. */
  async resume(viewer: Viewer, orderId: string): Promise<OrderDetails> {
    const order = await this.prisma.pharmacyOrder.findUnique({
      where: { id: orderId, profileId: viewer.profileId },
      include: WITH_ITEMS,
    });
    if (!order) throw orderNotFound();
    if (OVER.includes(order.status) || order.status === 'AWAITING_PAYMENT') throw notChangeable();
    if (order.status === 'ON_HOLD') {
      const isEmpty = !order.items.some(({ status }) => status === 'ACTIVE');
      if (isEmpty || order.answerBy! <= new Date()) throw notChangeable();
      await this.desk.resume(order.hisOrderId!);
      await this.record(viewer, 'pharmacy_order.resumed', orderId);
    }
    return this.read(viewer, orderId);
  }

  /** Uses a substitute, or leaves the item out. Safe to repeat. */
  async answer(
    viewer: Viewer,
    orderId: string,
    substitutionId: string,
    isApproved: boolean,
  ): Promise<OrderDetails> {
    await this.read(viewer, orderId);
    await this.balance.change(orderId, async (order, tx) => {
      const item = order.items.find(({ substitutions }) =>
        substitutions.some(({ id }) => id === substitutionId),
      );
      const substitution = item?.substitutions.find(({ id }) => id === substitutionId);
      if (!item || !substitution) {
        throw apiError(
          HttpStatus.NOT_FOUND,
          'SUBSTITUTE_NOT_FOUND',
          'This substitute was not found.',
        );
      }
      const { status, answerBy } = substitution;
      const isRepeated = isApproved
        ? status === 'APPROVED' || status === 'ACCEPTED'
        : status === 'DECLINED';
      if (isRepeated) return;
      // One that still has to be paid can be declined after all.
      const isOpen = status === 'PROPOSED' || status === 'APPROVED';
      const isCurrent = currentSubstitution(item) === substitution && item.status === 'ACTIVE';
      if (!isOpen || !isCurrent || !isChangeable(order.status) || answerBy <= new Date()) {
        throw apiError(
          HttpStatus.CONFLICT,
          'SUBSTITUTE_CLOSED',
          'This substitute can no longer be answered.',
        );
      }
      await tx.pharmacySubstitution.update({
        where: { id: substitutionId },
        data: { status: isApproved ? 'APPROVED' : 'DECLINED', answeredAt: new Date() },
      });
      if (!isApproved) {
        await tx.pharmacyOrderItem.update({
          where: { orderId_medicineId: { orderId, medicineId: item.medicineId } },
          data: { status: 'REMOVED' },
        });
      }
      const action = isApproved
        ? 'pharmacy_substitution.approved'
        : 'pharmacy_substitution.declined';
      await this.record(viewer, action, orderId, tx);
    });
    return this.read(viewer, orderId);
  }

  private async read({ profileId }: Viewer, orderId: string): Promise<OrderDetails> {
    const order = await this.prisma.pharmacyOrder.findUnique({
      where: { id: orderId, profileId },
      include: WITH_ITEMS,
    });
    if (!order) throw orderNotFound();
    const [view] = await this.views.describe([order]);
    return view!;
  }

  /** What an earlier try of the same request saved. Null if there was none. */
  private async placed({ profileId }: Viewer, ids: string[]): Promise<OrderDetails[] | null> {
    const orders = await this.prisma.pharmacyOrder.findMany({
      where: { id: { in: ids } },
      include: WITH_ITEMS,
    });
    if (orders.length === 0) return null;
    if (orders.some((order) => order.profileId !== profileId)) throw idUsed();
    orders.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return this.views.describe(orders);
  }

  /** The order as it is, or what can be delivered and what cannot. */
  private async split({ id, pickupOrderId, ...request }: NewOrder): Promise<OrderPart[]> {
    const { branchId, items, fulfilment, pincode } = request;
    const cart: Cart = { branchId, items, fulfilment, pincode };
    if (!pickupOrderId || fulfilment !== 'delivery') return [{ id, cart }];
    const ids = items.map(({ medicineId }) => medicineId);
    const medicines = await this.carts.medicines(ids, branchId);
    const isPickupOnly = ({ medicineId }: { medicineId: string }) =>
      medicines.get(medicineId)!.pickupOnly !== undefined;
    const toPickUp = items.filter(isPickupOnly);
    const toDeliver = items.filter((item) => !isPickupOnly(item));
    const pickup: Cart = { branchId, items: toPickUp, fulfilment: 'pickup' };
    if (toPickUp.length === 0) return [{ id, cart }];
    if (toDeliver.length === 0) return [{ id, cart: pickup }];
    return [
      { id, cart: { ...cart, items: toDeliver } },
      { id: pickupOrderId, cart: pickup },
    ];
  }

  /** The pharmacist decides whether the prescription is good. There only has to be one here. */
  private async requirePrescription(
    viewer: Viewer,
    { prescriptionIds, uploadIds }: NewOrder,
    carts: PricedCart[],
  ): Promise<void> {
    const medicineIds = carts
      .flatMap(({ lines }) => lines)
      .filter(({ medicine }) => medicine.prescriptionRequired)
      .map(({ medicine }) => medicine.medicineId);
    if (medicineIds.length > 0 && prescriptionIds.length === 0 && uploadIds.length === 0) {
      throw apiError(
        HttpStatus.CONFLICT,
        'PRESCRIPTION_REQUIRED',
        'Some of these medicines need a prescription.',
        { medicineIds },
      );
    }
    for (const prescriptionId of prescriptionIds) {
      await this.access.requireOwn(viewer, this.records.getPrescription(prescriptionId));
    }
  }

  private record(
    { accountId, profileId, info }: Viewer,
    action: `${string}.${string}`,
    orderId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    return this.audit.record(
      {
        actor: { type: 'ACCOUNT', id: accountId },
        action,
        profileId,
        entity: { type: 'pharmacy_order', id: orderId },
        ...info,
      },
      tx,
    );
  }
}

function toRow(
  profileId: string,
  id: string,
  { branchId, fulfilment, pincode }: Cart,
  { quote, lines }: PricedCart,
  { deliveryAddress, prescriptionIds, uploadIds }: NewOrder,
): Prisma.PharmacyOrderUncheckedCreateInput {
  return {
    id,
    profileId,
    branchId,
    ...(fulfilment === 'delivery'
      ? { fulfilment: 'DELIVERY', deliveryAddress, pincode }
      : { fulfilment: 'PICKUP' }),
    deliveryFeePaise: quote.deliveryFeePaise,
    prescriptionIds,
    uploadIds,
    answerBy: new Date(Date.now() + PAY_WITHIN_MS),
    items: {
      create: lines.map(({ medicine, quantity }, position) => ({
        medicineId: medicine.medicineId,
        position,
        name: medicine.name,
        genericName: medicine.genericName,
        form: medicine.form,
        strength: medicine.strength,
        packSize: medicine.packSize,
        quantity,
        unitPricePaise: medicine.pricePaise,
        prescriptionRequired: medicine.prescriptionRequired,
        needsOriginal: medicine.pickupOnly === 'schedule-x',
      })),
    },
  };
}

function idUsed() {
  return apiError(HttpStatus.CONFLICT, 'ORDER_ID_USED', 'Choose a new ID and try again.');
}

function notChangeable() {
  return apiError(
    HttpStatus.CONFLICT,
    'ORDER_NOT_CHANGEABLE',
    'This order can no longer be changed.',
  );
}
