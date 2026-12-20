import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../config/api-error.js';
import {
  PharmacyPort,
  type DeliveryTerms,
  type Medicine,
  type Pharmacy,
} from '../integrations/ports/pharmacy.port.js';
import { medicineView, type MedicineView } from './catalog.service.js';
import { PharmacyDirectoryService } from './pharmacy-directory.service.js';

export interface CartItem {
  medicineId: string;
  /** Packs. */
  quantity: number;
}

export interface Cart {
  branchId: string;
  items: CartItem[];
  fulfilment: 'pickup' | 'delivery';
  /** Only for a delivery. */
  pincode?: string;
}

/** What has to change before the cart can be ordered. Placing it all the same gives it as an error. */
export type CartProblem =
  | { code: 'COUNTER_ONLY_ITEMS' | 'OUT_OF_STOCK' | 'PICKUP_ONLY_ITEMS'; medicineIds: string[] }
  /** The branches that do deliver there. Empty: pickup is the only way. */
  | { code: 'OUTSIDE_DELIVERY_AREA'; branchIds: string[] }
  | { code: 'BELOW_MINIMUM_ORDER'; shortfallPaise: number };

export interface Quote {
  items: { medicine: MedicineView; quantity: number; amountPaise: number }[];
  itemsPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  prescriptionRequired: boolean;
  problems: CartProblem[];
}

export interface PricedCart {
  quote: Quote;
  lines: { medicine: Medicine; quantity: number }[];
}

const MESSAGE: Record<CartProblem['code'], string> = {
  COUNTER_ONLY_ITEMS: 'Some of these medicines are only sold at the counter.',
  OUT_OF_STOCK: 'Some of these medicines are not in stock at this branch.',
  PICKUP_ONLY_ITEMS: 'Some of these medicines cannot be delivered.',
  OUTSIDE_DELIVERY_AREA: 'This branch does not deliver to this address.',
  BELOW_MINIMUM_ORDER: 'This order is too small for home delivery.',
};

/** Prices a cart with the pharmacy's own prices and rules. Nothing from the phone counts. */
@Injectable()
export class CartService {
  constructor(
    private readonly pharmacy: PharmacyPort,
    private readonly directory: PharmacyDirectoryService,
  ) {}

  async price(cart: Cart): Promise<PricedCart> {
    const { branchId, items } = cart;
    const { chosen, all } = await this.directory.open(branchId);
    const ids = items.map(({ medicineId }) => medicineId);
    const [medicines, stock] = await Promise.all([
      this.medicines(ids, branchId),
      this.pharmacy.checkStock(ids, branchId),
    ]);
    const lines = items.map(({ medicineId, quantity }) => {
      const available = stock.find((level) => level.medicineId === medicineId)?.available ?? 0;
      return { medicine: medicines.get(medicineId)!, quantity, available };
    });
    const itemsPaise = lines.reduce(
      (sum, { medicine, quantity }) => sum + medicine.pricePaise * quantity,
      0,
    );
    const terms = cart.fulfilment === 'delivery' ? chosen.delivery : undefined;
    const deliveryFeePaise = terms ? feeOf(terms, itemsPaise) : 0;
    return {
      lines,
      quote: {
        items: lines.map(({ medicine, quantity, available }) => ({
          medicine: medicineView(medicine, available),
          quantity,
          amountPaise: medicine.pricePaise * quantity,
        })),
        itemsPaise,
        deliveryFeePaise,
        totalPaise: itemsPaise + deliveryFeePaise,
        prescriptionRequired: lines.some(({ medicine }) => medicine.prescriptionRequired),
        problems: [
          ...itemProblems(lines),
          ...(cart.fulfilment === 'delivery'
            ? deliveryProblems(cart.pincode!, lines, itemsPaise, chosen, all)
            : []),
        ],
      },
    };
  }

  /** By ID, as this branch sells them. */
  async medicines(ids: string[], branchId: string): Promise<Map<string, Medicine>> {
    const found = await this.pharmacy.getMedicines(ids, branchId);
    const medicines = new Map(found.map((medicine) => [medicine.medicineId, medicine]));
    const missing = ids.filter((id) => !medicines.has(id));
    if (missing.length === 0) return medicines;
    throw apiError(
      HttpStatus.CONFLICT,
      'MEDICINE_NOT_FOUND',
      'This branch no longer sells some of these medicines.',
      { medicineIds: missing },
    );
  }
}

/** Refuses a cart that cannot be ordered as it is. */
export function requireNoProblems({ problems }: Quote): void {
  const [problem] = problems;
  if (!problem) return;
  const { code, ...details } = problem;
  throw apiError(HttpStatus.CONFLICT, code, MESSAGE[code], details);
}

function feeOf({ feePaise, freeFromPaise }: DeliveryTerms, itemsPaise: number): number {
  return freeFromPaise !== undefined && itemsPaise >= freeFromPaise ? 0 : feePaise;
}

type Line = { medicine: Medicine; quantity: number; available: number };

const idsOf = (lines: Line[]) => lines.map(({ medicine }) => medicine.medicineId);

function itemProblems(lines: Line[]): CartProblem[] {
  const counterOnly = lines.filter(({ medicine }) => medicine.restricted);
  const missing = lines.filter(({ quantity, available }) => quantity > available);
  return [
    ...(counterOnly.length > 0
      ? [{ code: 'COUNTER_ONLY_ITEMS' as const, medicineIds: idsOf(counterOnly) }]
      : []),
    ...(missing.length > 0 ? [{ code: 'OUT_OF_STOCK' as const, medicineIds: idsOf(missing) }] : []),
  ];
}

function deliveryProblems(
  pincode: string,
  lines: Line[],
  itemsPaise: number,
  { delivery }: Pharmacy,
  pharmacies: Pharmacy[],
): CartProblem[] {
  const problems: CartProblem[] = [];
  const covers = (terms?: DeliveryTerms) => terms?.pincodes.includes(pincode) ?? false;
  if (!delivery || !covers(delivery)) {
    const others = pharmacies.filter((pharmacy) => covers(pharmacy.delivery));
    problems.push({
      code: 'OUTSIDE_DELIVERY_AREA',
      branchIds: others.map(({ branchId }) => branchId),
    });
  }
  const pickupOnly = lines.filter(({ medicine }) => medicine.pickupOnly);
  if (pickupOnly.length > 0) {
    problems.push({ code: 'PICKUP_ONLY_ITEMS', medicineIds: idsOf(pickupOnly) });
  }
  const shortfallPaise = (delivery?.minimumPaise ?? 0) - itemsPaise;
  if (shortfallPaise > 0) problems.push({ code: 'BELOW_MINIMUM_ORDER', shortfallPaise });
  return problems;
}
