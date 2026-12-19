import type { IsoDateTime, Paise } from './common.js';

export interface Medicine {
  medicineId: string;
  name: string;
  genericName: string;
  form: string;
  strength: string;
  packSize: string;
  pricePaise: Paise;
  prescriptionRequired: boolean;
  /** Medicines that may not be sold through the app at all, such as narcotics. */
  restricted: boolean;
}

export interface StockLevel {
  medicineId: string;
  branchId: string;
  available: number;
}

export interface PharmacyOrderItem {
  medicineId: string;
  quantity: number;
  /** Whether the pharmacist may swap in an equivalent if this item is out of stock. */
  substituteAllowed: boolean;
}

export interface NewPharmacyOrder {
  patientId: string;
  branchId: string;
  items: PharmacyOrderItem[];
  fulfilment: 'pickup' | 'delivery';
  deliveryAddress?: string;
  prescriptionIds: string[];
}

export type PharmacyOrderStatus =
  | 'placed'
  | 'verifying-prescription'
  | 'packed'
  | 'ready-for-pickup'
  | 'out-for-delivery'
  | 'delivered'
  | 'cancelled';

export interface PharmacyOrderLine extends PharmacyOrderItem {
  /** Set when the pharmacist substituted an equivalent medicine. */
  substitutedWithMedicineId?: string;
}

export interface PharmacyOrder extends Omit<NewPharmacyOrder, 'items'> {
  orderId: string;
  items: PharmacyOrderLine[];
  status: PharmacyOrderStatus;
  placedAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** The hospital pharmacy's catalog, stock and orders. */
export abstract class PharmacyPort {
  abstract searchCatalog(text: string, branchId: string): Promise<Medicine[]>;

  abstract checkStock(medicineIds: string[], branchId: string): Promise<StockLevel[]>;

  abstract placeOrder(order: NewPharmacyOrder): Promise<PharmacyOrder>;

  abstract getOrder(orderId: string): Promise<PharmacyOrder | null>;

  /** Every order of one patient, open or closed. */
  abstract listOrders(patientId: string): Promise<PharmacyOrder[]>;

  /** Throws `CONFLICT` once the order has been dispatched. */
  abstract cancelOrder(orderId: string, reason: string): Promise<PharmacyOrder>;
}
