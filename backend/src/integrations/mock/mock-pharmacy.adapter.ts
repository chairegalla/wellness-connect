import { randomInt, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError, type IsoDateTime } from '../ports/common.js';
import {
  PharmacyPort,
  type Medicine,
  type NewPharmacyOrder,
  type Pharmacy,
  type PharmacyOrder,
  type PharmacyOrderLine,
  type StockLevel,
} from '../ports/pharmacy.port.js';
import { MEDICINES, NO_COLD_DELIVERY, PHARMACIES, buildStock, mapById } from './fixtures/index.js';

const CHANGEABLE: PharmacyOrder['status'][] = ['placed', 'on-hold', 'verified'];

@Injectable()
export class MockPharmacyAdapter implements PharmacyPort {
  protected readonly medicines: Map<string, Medicine> = mapById(MEDICINES, 'medicineId');
  protected readonly pharmacies: Map<string, Pharmacy> = mapById(PHARMACIES, 'branchId');
  /** Stock by `${branchId}:${medicineId}`. */
  protected readonly stock: Map<string, number> = buildStock();
  protected readonly orders = new Map<string, PharmacyOrder>();
  /** What the pharmacy was given, by reference. Not part of the port. */
  readonly requests = new Map<string, NewPharmacyOrder>();

  async listPharmacies(): Promise<Pharmacy[]> {
    return [...this.pharmacies.values()];
  }

  async searchCatalog(text: string, branchId: string): Promise<Medicine[]> {
    const query = text.toLowerCase();
    return [...this.medicines.values()]
      .filter(
        (medicine) =>
          medicine.name.toLowerCase().includes(query) ||
          medicine.genericName.toLowerCase().includes(query),
      )
      .map((medicine) => atBranch(medicine, branchId));
  }

  async getMedicines(medicineIds: string[], branchId: string): Promise<Medicine[]> {
    return medicineIds.flatMap((id) => {
      const medicine = this.medicines.get(id);
      return medicine ? [atBranch(medicine, branchId)] : [];
    });
  }

  async checkStock(medicineIds: string[], branchId: string): Promise<StockLevel[]> {
    return medicineIds.map((medicineId) => ({
      medicineId,
      branchId,
      available: this.stock.get(`${branchId}:${medicineId}`) ?? 0,
    }));
  }

  async placeOrder(order: NewPharmacyOrder): Promise<PharmacyOrder> {
    const known = [...this.orders.values()].find(({ reference }) => reference === order.reference);
    if (known) return known;
    for (const item of order.items) {
      const medicine = this.medicines.get(item.medicineId);
      if (!medicine) throw new PortError('REJECTED', `Medicine ${item.medicineId} not found`);
      if (medicine.restricted) {
        throw new PortError('REJECTED', `${medicine.name} cannot be ordered through the app`);
      }
    }
    this.requests.set(order.reference, order);
    return this.save({
      orderId: `PH-${randomUUID()}`,
      reference: order.reference,
      items: order.items.map((item) => ({ ...item, status: 'active' })),
      status: 'placed',
      updatedAt: '',
    });
  }

  async getOrder(orderId: string): Promise<PharmacyOrder | null> {
    return this.orders.get(orderId) ?? null;
  }

  async listOrderChanges(since: IsoDateTime): Promise<PharmacyOrder[]> {
    return [...this.orders.values()].filter(
      ({ updatedAt }) => Date.parse(updatedAt) >= Date.parse(since),
    );
  }

  async cancelOrder(orderId: string, _reason: string): Promise<PharmacyOrder> {
    return this.save({ ...this.changeable(orderId), status: 'cancelled' });
  }

  async resumeOrder(orderId: string): Promise<PharmacyOrder> {
    const order = this.changeable(orderId);
    if (order.status !== 'on-hold' || !order.items.some(({ status }) => status === 'active')) {
      throw new PortError('CONFLICT', `Order ${orderId} cannot go on`);
    }
    return this.save({ ...order, status: 'verified', message: undefined });
  }

  async answerSubstitution(
    orderId: string,
    substitutionId: string,
    isApproved: boolean,
  ): Promise<PharmacyOrder> {
    const answer = isApproved ? 'approved' : 'declined';
    const known = this.orders.get(orderId)?.items.find(isFor(substitutionId));
    if (known?.substitution?.status === answer) return this.orders.get(orderId)!;
    const order = this.changeable(orderId);
    if (known?.substitution?.status !== 'proposed') {
      throw new PortError('CONFLICT', `Substitution ${substitutionId} is not open`);
    }
    const items = order.items.map((item): PharmacyOrderLine =>
      item === known
        ? {
            ...item,
            status: isApproved ? item.status : 'removed',
            substitution: { ...item.substitution!, status: answer },
          }
        : item,
    );
    const isEmpty = !items.some(({ status }) => status === 'active');
    return this.save({ ...order, items, status: isEmpty ? 'cancelled' : order.status });
  }

  /** Test and local-development helper, not part of the port: what the pharmacy's staff do. */
  simulateStatus(orderId: string, status: PharmacyOrder['status'], message?: string) {
    const order = this.orders.get(orderId)!;
    const isReady = status === 'ready-for-pickup';
    const pickupCode = isReady ? String(randomInt(1_000, 10_000)) : order.pickupCode;
    return this.save({ ...order, status, message, pickupCode });
  }

  /** The same kind of helper: the pharmacist refuses the prescription for these medicines. */
  simulateRejection(orderId: string, medicineIds: string[], message?: string) {
    const order = this.changeable(orderId);
    const items = order.items.map((item): PharmacyOrderLine =>
      medicineIds.includes(item.medicineId) ? { ...item, status: 'rejected' } : item,
    );
    return this.save({ ...order, items, status: 'on-hold', message });
  }

  /** The same kind of helper: the pharmacist offers another medicine for one out of stock. */
  simulateProposal(
    orderId: string,
    medicineId: string,
    substituteId: string,
    proposedAt = new Date(),
  ) {
    const order = this.changeable(orderId);
    const substitution = {
      substitutionId: `SUB-${randomUUID()}`,
      medicine: this.medicines.get(substituteId)!,
      proposedAt: proposedAt.toISOString(),
      status: 'proposed' as const,
    };
    const items = order.items.map((item) =>
      item.medicineId === medicineId ? { ...item, substitution } : item,
    );
    this.save({ ...order, items });
    return substitution.substitutionId;
  }

  private changeable(orderId: string): PharmacyOrder {
    const order = this.orders.get(orderId);
    if (!order) throw new PortError('NOT_FOUND', `Order ${orderId} not found`);
    if (!CHANGEABLE.includes(order.status)) {
      throw new PortError('CONFLICT', `Order ${orderId} can no longer be changed`);
    }
    return order;
  }

  private save(order: PharmacyOrder): PharmacyOrder {
    const saved = { ...order, updatedAt: new Date().toISOString() };
    this.orders.set(order.orderId, saved);
    return saved;
  }
}

const isFor = (id: string) => (item: PharmacyOrderLine) => item.substitution?.substitutionId === id;

/** Not every branch can deliver what has to stay cold. */
function atBranch(medicine: Medicine, branchId: string): Medicine {
  if (medicine.pickupOnly !== 'cold-storage' || NO_COLD_DELIVERY.includes(branchId)) {
    return medicine;
  }
  return { ...medicine, pickupOnly: undefined };
}
