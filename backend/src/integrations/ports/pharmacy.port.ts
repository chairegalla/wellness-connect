import type { DocumentFile, IsoDateTime, Paise } from './common.js';

/** A medicine as one branch sells it. */
export interface Medicine {
  medicineId: string;
  name: string;
  /** What it is made of. Two medicines with the same composition have the same text here. */
  genericName: string;
  form: string;
  strength: string;
  packSize: string;
  /** For one pack, with GST. */
  pricePaise: Paise;
  prescriptionRequired: boolean;
  /** Medicines that may not be sold through the app at all, such as narcotics. */
  restricted: boolean;
  /**
   * Why this branch may not deliver it: the law (Schedule X, where the patient also has to show
   * the original prescription), or cold storage it has no transport for. Absent: it can.
   */
  pickupOnly?: 'schedule-x' | 'cold-storage';
}

export interface StockLevel {
  medicineId: string;
  branchId: string;
  available: number;
}

/** What a branch asks for home delivery, and where it delivers. */
export interface DeliveryTerms {
  /** PIN codes. */
  pincodes: string[];
  feePaise: Paise;
  /** From this value of the medicines on, delivery is free. Absent: never. */
  freeFromPaise?: Paise;
  /** The least value of the medicines in an order. 0 when there is no minimum. */
  minimumPaise: Paise;
}

export interface Pharmacy {
  branchId: string;
  phone: string;
  /** Absent when the branch does not deliver. */
  delivery?: DeliveryTerms;
}

/** One line for each medicine: the same medicine is never in an order twice. */
export interface PharmacyOrderItem {
  medicineId: string;
  /** Packs. */
  quantity: number;
}

export interface NewPharmacyOrder {
  /** The backend's own ID for it. */
  reference: string;
  patientId: string;
  branchId: string;
  items: PharmacyOrderItem[];
  fulfilment: 'pickup' | 'delivery';
  deliveryAddress?: string;
  /** Prescriptions of the hospital, by their ID. */
  prescriptionIds: string[];
  /** Photos or scans of other prescriptions. */
  prescriptionFiles: DocumentFile[];
}

/** `on-hold`: the pharmacist has rejected the prescription, and the patient has to decide. */
export type PharmacyOrderStatus =
  | 'placed'
  | 'on-hold'
  | 'verified'
  | 'packed'
  | 'ready-for-pickup'
  | 'out-for-delivery'
  | 'delivered'
  | 'cancelled';

/** A medicine that the pharmacist offers for one that is out of stock. */
export interface Substitution {
  substitutionId: string;
  /** Of the same composition, form and strength. */
  medicine: Medicine;
  proposedAt: IsoDateTime;
  status: 'proposed' | 'approved' | 'declined';
}

export interface PharmacyOrderLine extends PharmacyOrderItem {
  /**
   * `rejected`: the prescription does not cover it. `removed`: it is out of stock, and there is no
   * substitute, or the patient declined it. Neither is ever taken back.
   */
  status: 'active' | 'rejected' | 'removed';
  substitution?: Substitution;
}

export interface PharmacyOrder {
  orderId: string;
  /** The ID from `NewPharmacyOrder`. */
  reference: string;
  items: PharmacyOrderLine[];
  status: PharmacyOrderStatus;
  /** Why it is on hold or was cancelled, in words for the patient. */
  message?: string;
  /** What the patient shows at the counter. There from `ready-for-pickup` on. */
  pickupCode?: string;
  /** The last change of any kind. */
  updatedAt: IsoDateTime;
}

/**
 * The hospital pharmacy's catalog, stock and orders. It only gets orders that have been paid, and
 * it decides alone whether an order can still be changed: from `packed` on it cannot.
 */
export abstract class PharmacyPort {
  abstract listPharmacies(): Promise<Pharmacy[]>;

  /** By brand or generic name. */
  abstract searchCatalog(text: string, branchId: string): Promise<Medicine[]>;

  /** Leaves out those that the branch does not sell. */
  abstract getMedicines(medicineIds: string[], branchId: string): Promise<Medicine[]>;

  abstract checkStock(medicineIds: string[], branchId: string): Promise<StockLevel[]>;

  /**
   * The same `reference` again gives the first order. Throws `REJECTED` only when there certainly
   * is no order, because the patient then gets the money back.
   */
  abstract placeOrder(order: NewPharmacyOrder): Promise<PharmacyOrder>;

  abstract getOrder(orderId: string): Promise<PharmacyOrder | null>;

  /** The orders of all patients that changed at or after this time, in any order. */
  abstract listOrderChanges(since: IsoDateTime): Promise<PharmacyOrder[]>;

  /** Throws `CONFLICT` once the order is packed, or when it was cancelled before. */
  abstract cancelOrder(orderId: string, reason: string): Promise<PharmacyOrder>;

  /** Goes on without the rejected items. Throws `CONFLICT` when the order is not on hold. */
  abstract resumeOrder(orderId: string): Promise<PharmacyOrder>;

  /**
   * The patient's answer. Declining removes the item, and an order without any items left becomes
   * `cancelled`. The same answer may come twice. Throws `CONFLICT` when the proposal is gone.
   */
  abstract answerSubstitution(
    orderId: string,
    substitutionId: string,
    isApproved: boolean,
  ): Promise<PharmacyOrder>;
}
