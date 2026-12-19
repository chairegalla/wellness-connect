import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError } from '../ports/common.js';
import {
  PharmacyPort,
  type Medicine,
  type NewPharmacyOrder,
  type PharmacyOrder,
  type StockLevel,
} from '../ports/pharmacy.port.js';
import { MEDICINES, buildStock, mapById } from './fixtures/index.js';

const DISPATCHED: PharmacyOrder['status'][] = ['out-for-delivery', 'delivered', 'cancelled'];

@Injectable()
export class MockPharmacyAdapter implements PharmacyPort {
  protected readonly medicines: Map<string, Medicine> = mapById(MEDICINES, 'medicineId');
  /** Stock by `${branchId}:${medicineId}`. */
  protected readonly stock: Map<string, number> = buildStock();
  protected readonly orders = new Map<string, PharmacyOrder>();

  async searchCatalog(text: string, _branchId: string): Promise<Medicine[]> {
    const query = text.toLowerCase();
    return [...this.medicines.values()].filter(
      (medicine) =>
        medicine.name.toLowerCase().includes(query) ||
        medicine.genericName.toLowerCase().includes(query),
    );
  }

  async checkStock(medicineIds: string[], branchId: string): Promise<StockLevel[]> {
    return medicineIds.map((medicineId) => ({
      medicineId,
      branchId,
      available: this.stock.get(`${branchId}:${medicineId}`) ?? 0,
    }));
  }

  async placeOrder(order: NewPharmacyOrder): Promise<PharmacyOrder> {
    for (const item of order.items) {
      const medicine = this.medicines.get(item.medicineId);
      if (!medicine) throw new PortError('NOT_FOUND', `Medicine ${item.medicineId} not found`);
      if (medicine.restricted) {
        throw new PortError('REJECTED', `${medicine.name} cannot be ordered through the app`);
      }
    }
    const now = new Date().toISOString();
    const placed: PharmacyOrder = {
      ...order,
      orderId: randomUUID(),
      items: order.items.map((item) => ({ ...item })),
      status: order.prescriptionIds.length > 0 ? 'verifying-prescription' : 'placed',
      placedAt: now,
      updatedAt: now,
    };
    this.orders.set(placed.orderId, placed);
    return placed;
  }

  async getOrder(orderId: string): Promise<PharmacyOrder | null> {
    return this.orders.get(orderId) ?? null;
  }

  async listOrders(patientId: string): Promise<PharmacyOrder[]> {
    return [...this.orders.values()].filter((order) => order.patientId === patientId);
  }

  async cancelOrder(orderId: string, _reason: string): Promise<PharmacyOrder> {
    const order = this.orders.get(orderId);
    if (!order) throw new PortError('NOT_FOUND', `Order ${orderId} not found`);
    if (DISPATCHED.includes(order.status)) {
      throw new PortError('CONFLICT', `Order ${orderId} can no longer be cancelled`);
    }
    const cancelled: PharmacyOrder = {
      ...order,
      status: 'cancelled',
      updatedAt: new Date().toISOString(),
    };
    this.orders.set(orderId, cancelled);
    return cancelled;
  }
}
