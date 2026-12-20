import { Injectable } from '@nestjs/common';
import { PharmacyPort, type Medicine } from '../integrations/ports/pharmacy.port.js';
import { RecordsPort, type PrescriptionItem } from '../integrations/ports/records.port.js';
import { RecordAccessService, type Viewer } from '../records/record-access.service.js';
import { PharmacyDirectoryService } from './pharmacy-directory.service.js';
import { isPrescribed, packsFor } from './prescribed-medicine.js';

const MAX_RESULTS = 50;
/** The most packs of one medicine in an order. */
export const MAX_PACKS = 99;

type CopiedFields =
  | 'medicineId'
  | 'name'
  | 'genericName'
  | 'form'
  | 'strength'
  | 'packSize'
  | 'pricePaise'
  | 'prescriptionRequired';

export interface MedicineView extends Pick<Medicine, CopiedFields> {
  /** `counter-only`: not sold through the app. */
  availability: 'delivery-and-pickup' | 'pickup-only' | 'counter-only';
  /** Only for `pickup-only`. */
  pickupOnlyReason: NonNullable<Medicine['pickupOnly']> | null;
  inStock: boolean;
}

export interface PrescriptionCart {
  items: {
    medicine: MedicineView;
    quantity: number;
    /** False: the prescription does not say how much is needed, so this is only one pack. */
    isCalculated: boolean;
  }[];
  leftOut: { name: string; reason: 'not-refillable' | 'not-found' | 'counter-only' }[];
}

/** What a branch pharmacy sells. */
@Injectable()
export class CatalogService {
  constructor(
    private readonly pharmacy: PharmacyPort,
    private readonly records: RecordsPort,
    private readonly access: RecordAccessService,
    private readonly directory: PharmacyDirectoryService,
  ) {}

  async search(text: string, branchId: string): Promise<MedicineView[]> {
    await this.directory.open(branchId);
    const found = await this.pharmacy.searchCatalog(text, branchId);
    return this.describe(found.slice(0, MAX_RESULTS), branchId);
  }

  /** The medicines of a prescription, in as many packs as the whole course needs. */
  async fromPrescription(
    viewer: Viewer,
    prescriptionId: string,
    branchId: string,
  ): Promise<PrescriptionCart> {
    const prescription = await this.access.requireOwn(
      viewer,
      this.records.getPrescription(prescriptionId),
    );
    await this.directory.open(branchId);
    const cart: PrescriptionCart = { items: [], leftOut: [] };
    for (const item of prescription.items) {
      const leaveOut = (reason: PrescriptionCart['leftOut'][number]['reason']) =>
        cart.leftOut.push({ name: item.medicineName, reason });
      if (!item.refillable) {
        leaveOut('not-refillable');
        continue;
      }
      const medicine = await this.find(item, branchId);
      if (!medicine) leaveOut('not-found');
      else if (medicine.availability === 'counter-only') leaveOut('counter-only');
      else this.addTo(cart, item, medicine);
    }
    await this.access.log(viewer, 'prescription.viewed', prescriptionId);
    return cart;
  }

  private addTo(cart: PrescriptionCart, item: PrescriptionItem, medicine: MedicineView): void {
    const packs = packsFor(item, medicine.packSize);
    const known = cart.items.find((line) => line.medicine.medicineId === medicine.medicineId);
    if (known) {
      // Prescribed in two doses. The patient has to look at the number of packs.
      known.quantity = Math.min(MAX_PACKS, known.quantity + (packs ?? 0));
      known.isCalculated = false;
      return;
    }
    const isCalculated = packs !== null && packs <= MAX_PACKS;
    cart.items.push({ medicine, quantity: isCalculated ? packs : 1, isCalculated });
  }

  /** If several are the prescribed one: the cheapest that is in stock. */
  private async find(item: PrescriptionItem, branchId: string): Promise<MedicineView | null> {
    const [ingredient] = item.ingredients;
    if (!ingredient) return null;
    const found = await this.pharmacy.searchCatalog(ingredient, branchId);
    const matches = await this.describe(
      found.filter((medicine) => isPrescribed(item, medicine)),
      branchId,
    );
    matches.sort((a, b) => Number(b.inStock) - Number(a.inStock) || a.pricePaise - b.pricePaise);
    return matches[0] ?? null;
  }

  private async describe(medicines: Medicine[], branchId: string): Promise<MedicineView[]> {
    if (medicines.length === 0) return [];
    const ids = medicines.map(({ medicineId }) => medicineId);
    const stock = await this.pharmacy.checkStock(ids, branchId);
    return medicines.map((medicine) => {
      const level = stock.find(({ medicineId }) => medicineId === medicine.medicineId);
      return medicineView(medicine, level?.available ?? 0);
    });
  }
}

export function medicineView(medicine: Medicine, available: number): MedicineView {
  const { medicineId, name, genericName, form, strength, packSize } = medicine;
  const { pricePaise, prescriptionRequired, restricted, pickupOnly } = medicine;
  return {
    medicineId,
    name,
    genericName,
    form,
    strength,
    packSize,
    pricePaise,
    prescriptionRequired,
    availability: restricted ? 'counter-only' : pickupOnly ? 'pickup-only' : 'delivery-and-pickup',
    pickupOnlyReason: (!restricted && pickupOnly) || null,
    inStock: available > 0,
  };
}
