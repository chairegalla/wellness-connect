import { z } from 'zod';
import { branchSchema } from './branches';

/*
 * Medicines and the pharmacy orders of the person in the `X-Profile-Id` header. Every account
 * linked to the person sees and changes the same orders. Amounts are in paise, with GST, and always
 * come from the API: the phone only keeps the medicines and packs of the cart.
 *
 * GET  /v1/pharmacy/branches?pincode=                        Pharmacy[]
 * POST /v1/pharmacy/medicines/search                         MedicineSearch -> Medicine[]
 * GET  /v1/pharmacy/prescriptions/:prescriptionId/cart?branchId=   PrescriptionCart
 * POST /v1/pharmacy/quote                                    Cart -> CartQuote
 * POST /v1/pharmacy/prescription-uploads                     NewPrescriptionUpload -> { id }
 * GET  /v1/pharmacy/orders                                   PharmacyOrderList
 * POST /v1/pharmacy/orders                                   NewPharmacyOrder -> PlacedOrders
 * GET  /v1/pharmacy/orders/:orderId                          PharmacyOrder
 * POST /v1/pharmacy/orders/:orderId/cancel                   no body -> PharmacyOrder
 * POST /v1/pharmacy/orders/:orderId/resume                   no body -> PharmacyOrder
 * POST /v1/pharmacy/orders/:orderId/substitutes/:substitutionId   SubstituteAnswer -> PharmacyOrder
 *
 * How to order: price the cart with `quote` until it has no `problems`, place the order, and pay it
 * with POST /v1/payments (purpose PHARMACY_ORDER, and the `orderId` as `targetId`). The pharmacy
 * gets it once it is paid. After the checkout has closed, read the payment until it is settled.
 *
 * Errors: every code of `cartProblemSchema` (409, with the same details), MEDICINE_NOT_FOUND (409,
 * with `medicineIds`: the branch does not sell them any more), PRESCRIPTION_REQUIRED (409, with
 * `medicineIds`), UPLOAD_NOT_FOUND (409: add the photo again), RECORD_NOT_FOUND (404, the hospital
 * prescription), BRANCH_NOT_FOUND (400), PHARMACY_CLOSED (409), ORDER_NOT_FOUND (404),
 * ORDER_ID_USED and UPLOAD_ID_USED (409), ORDER_PACKED (409, with `pharmacyPhone`),
 * ORDER_NOT_CHANGEABLE (409), SUBSTITUTE_NOT_FOUND (404) and SUBSTITUTE_CLOSED (409: answered
 * already, or too late). For uploads also FILE_TOO_LARGE (413) and FILE_TYPE_NOT_ALLOWED (415).
 *
 * Notifications open `/order?id=<orderId>`.
 */

const isoTime = z.iso.datetime({ offset: true });
const branchShape = { branchId: true, name: true, city: true, address: true } as const;

export const pharmacySchema = branchSchema.pick(branchShape).extend({
  /** Of the pharmacy, not of the branch. */
  phone: z.string(),
  /** Null when this branch does not deliver. */
  delivery: z
    .object({
      feePaise: z.number(),
      /** From this value of the medicines on, delivery is free. Null: never. */
      freeFromPaise: z.number().nullable(),
      /** The least value of the medicines in an order. */
      minimumPaise: z.number(),
      /** Whether it delivers to the PIN code in the query. Null when there was none. */
      coversPincode: z.boolean().nullable(),
    })
    .nullable(),
});

/**
 * Response of GET /v1/pharmacy/branches. If no branch covers the PIN code of the patient's address,
 * offer pickup only.
 */
export const pharmacyListSchema = z.array(pharmacySchema);

/** A medicine as one branch sells it. */
export const medicineSchema = z.object({
  medicineId: z.string(),
  name: z.string(),
  genericName: z.string(),
  /** For example tablet or inhaler. */
  form: z.string(),
  strength: z.string(),
  packSize: z.string(),
  /** For one pack. */
  pricePaise: z.number(),
  prescriptionRequired: z.boolean(),
  /** `counter-only`: it cannot be ordered in the app at all. */
  availability: z.enum(['delivery-and-pickup', 'pickup-only', 'counter-only']),
  /** Why this branch cannot deliver it. For `schedule-x` the law forbids it. */
  pickupOnlyReason: z.enum(['schedule-x', 'cold-storage']).nullable(),
  inStock: z.boolean(),
});

/** Response of POST /v1/pharmacy/medicines/search: at most 50. */
export const medicineSearchResultSchema = z.array(medicineSchema);

/** What "Order from pharmacy" on a prescription puts in the cart. */
export const prescriptionCartSchema = z.object({
  items: z.array(
    z.object({
      medicine: medicineSchema,
      /** Packs for the whole prescribed duration. */
      quantity: z.number(),
      /** False: the API could not work out the packs, so ask the patient to check the number. */
      isCalculated: z.boolean(),
    }),
  ),
  /** Medicines of the prescription that are not in the cart. The patient can search for them. */
  leftOut: z.array(
    z.object({
      name: z.string(),
      reason: z.enum(['not-refillable', 'not-found', 'counter-only']),
    }),
  ),
});

/** What has to change before the cart can be ordered. */
export const cartProblemSchema = z.discriminatedUnion('code', [
  z.object({
    /** `OUT_OF_STOCK`: there are fewer packs than the patient wants. */
    code: z.enum(['COUNTER_ONLY_ITEMS', 'OUT_OF_STOCK']),
    medicineIds: z.array(z.string()),
  }),
  z.object({
    /** Offer pickup for the whole order, or splitting it: see `pickupOrderId`. */
    code: z.literal('PICKUP_ONLY_ITEMS'),
    medicineIds: z.array(z.string()),
  }),
  z.object({
    code: z.literal('OUTSIDE_DELIVERY_AREA'),
    /** The branches that do deliver there. Empty: offer pickup only. */
    branchIds: z.array(z.string()),
  }),
  /** Only for deliveries: pickup stays available. */
  z.object({ code: z.literal('BELOW_MINIMUM_ORDER'), shortfallPaise: z.number() }),
]);

/** Response of POST /v1/pharmacy/quote. To show a split order, ask for a quote of each part. */
export const cartQuoteSchema = z.object({
  items: z.array(
    z.object({ medicine: medicineSchema, quantity: z.number(), amountPaise: z.number() }),
  ),
  itemsPaise: z.number(),
  /** 0 for pickup, and when the delivery is free. */
  deliveryFeePaise: z.number(),
  totalPaise: z.number(),
  /** Then the order needs at least one of `prescriptionIds` and `uploadIds`. */
  prescriptionRequired: z.boolean(),
  /** Empty when it can be ordered. */
  problems: z.array(cartProblemSchema),
});

export const substituteSchema = z.object({
  substitutionId: z.string(),
  name: z.string(),
  packSize: z.string(),
  unitPricePaise: z.number(),
  /** For the whole quantity. Below 0 when it is cheaper, which is refunded. */
  differencePaise: z.number(),
  /**
   * - `proposed`: ask the patient.
   * - `awaiting-payment`: the patient wants it, and has to pay `duePaise` of the order.
   * - `accepted`: it is used instead of the item.
   * - `declined`, also when the patient did not answer in time, and `withdrawn` by the pharmacy.
   */
  status: z.enum(['proposed', 'awaiting-payment', 'accepted', 'declined', 'withdrawn']),
  /** 24 hours after the proposal. Without an answer, and the payment, the item is taken out. */
  answerBy: isoTime,
});

export const pharmacyOrderItemSchema = z.object({
  medicineId: z.string(),
  name: z.string(),
  strength: z.string(),
  packSize: z.string(),
  quantity: z.number(),
  /** The price when it was ordered. */
  unitPricePaise: z.number(),
  /** What it costs now: the price of an accepted substitute, or 0 when it was taken out. */
  amountPaise: z.number(),
  prescriptionRequired: z.boolean(),
  /** `rejected`: not covered by the prescription. `removed`: out of stock. Both are refunded. */
  status: z.enum(['active', 'rejected', 'removed']),
  /** The substitute that the pharmacist offers, or offered last. */
  substitute: substituteSchema.nullable(),
});

/** Response of GET /v1/pharmacy/orders/:orderId, and of every change to an order. */
export const pharmacyOrderSchema = z.object({
  orderId: z.string(),
  /**
   * - `awaiting-payment`: not at the pharmacy yet. Given up at `answerBy`.
   * - `on-hold`: the pharmacist rejected the prescription, see `message`. The rejected items are
   *   refunded, and the patient can go on without them (`canResume`) or cancel. Without a decision
   *   it is cancelled at `answerBy`.
   * - `delivered`: handed over, also for a pickup.
   */
  status: z.enum([
    'awaiting-payment',
    'placed',
    'on-hold',
    'verified',
    'packed',
    'ready-for-pickup',
    'out-for-delivery',
    'delivered',
    'cancelled',
  ]),
  /** Null when the branch is no longer listed. */
  branch: branchSchema.pick(branchShape).nullable(),
  pharmacyPhone: z.string().nullable(),
  fulfilment: z.enum(['pickup', 'delivery']),
  /** Null for a pickup. */
  delivery: z.object({ address: z.string(), pincode: z.string() }).nullable(),
  items: z.array(pharmacyOrderItemSchema),
  deliveryFeePaise: z.number(),
  /** What it costs now. 0 once it is cancelled, or when every item was taken out. */
  totalPaise: z.number(),
  paidPaise: z.number(),
  /** Including refunds that are still on their way. The payments have the details. */
  refundedPaise: z.number(),
  /** To pay now with POST /v1/payments: the new order, or the difference for substitutes. */
  duePaise: z.number(),
  /** A payment that is being processed. Until it ends, no other can be started. */
  paymentInProgressId: z.string().nullable(),
  /** Until when the patient has to pay or, on hold, to decide. Null for anything else. */
  answerBy: isoTime.nullable(),
  /** What the pharmacy wrote about the order, such as why it is on hold. */
  message: z.string().nullable(),
  canResume: z.boolean(),
  canCancel: z.boolean(),
  /**
   * `no-answer`: the patient did not decide about an order on hold. `nothing-left`: every item was
   * taken out. Null unless it is cancelled.
   */
  cancelReason: z.enum(['patient', 'pharmacy', 'not-paid', 'no-answer', 'nothing-left']).nullable(),
  /** To show at the counter. Null unless it is ready for pickup. */
  pickupCode: z.string().nullable(),
  /** The patient has to bring the original prescription. */
  needsOriginalPrescription: z.boolean(),
  prescriptionIds: z.array(z.string()),
  uploadIds: z.array(z.string()),
  createdAt: isoTime,
  /** When it was paid. */
  placedAt: isoTime.nullable(),
  updatedAt: isoTime,
});

/** Response of GET /v1/pharmacy/orders, newest first. The home screen shows the open ones. */
export const pharmacyOrderListSchema = z.object({
  open: z.array(pharmacyOrderSchema),
  /** The last 50 that were delivered or cancelled. */
  past: z.array(pharmacyOrderSchema),
});

/** Response of POST /v1/pharmacy/orders: two when it was split. Each is paid on its own. */
export const placedOrdersSchema = z.object({ orders: z.array(pharmacyOrderSchema) });

/** Comes with the error ORDER_PACKED. */
export const orderPackedSchema = z.object({ pharmacyPhone: z.string().nullable() });

export type Pharmacy = z.infer<typeof pharmacySchema>;
export type Medicine = z.infer<typeof medicineSchema>;
export type PrescriptionCart = z.infer<typeof prescriptionCartSchema>;
export type CartProblem = z.infer<typeof cartProblemSchema>;
export type CartQuote = z.infer<typeof cartQuoteSchema>;
export type Substitute = z.infer<typeof substituteSchema>;
export type PharmacyOrderItem = z.infer<typeof pharmacyOrderItemSchema>;
export type PharmacyOrder = z.infer<typeof pharmacyOrderSchema>;
export type PharmacyOrderList = z.infer<typeof pharmacyOrderListSchema>;

/** Body of POST /v1/pharmacy/medicines/search. */
export interface MedicineSearch {
  branchId: string;
  /** A brand or generic name, from 2 to 100 characters. */
  text: string;
}

/** Body of POST /v1/pharmacy/quote. */
export interface Cart {
  branchId: string;
  /** 1 to 50 medicines, each once, with 1 to 99 packs. */
  items: { medicineId: string; quantity: number }[];
  fulfilment: 'pickup' | 'delivery';
  /** Needed for a delivery: 6 digits. */
  pincode?: string;
}

/** The form (multipart/form-data) with the photo or scan in `file`: JPEG, PNG or PDF, up to 10 MB. */
export interface NewPrescriptionUpload {
  /** A new UUID from the phone. Unless an order uses it, it is deleted after a day. */
  id: string;
}

/** Body of POST /v1/pharmacy/orders. */
export interface NewPharmacyOrder extends Cart {
  /** A new UUID from the phone. Sending the same one again does not order twice. */
  id: string;
  /**
   * Another new UUID, to split a delivery: whatever cannot be delivered becomes a pickup order with
   * this ID. Only the rest has to reach the minimum for a delivery.
   */
  pickupOrderId?: string;
  /** Needed for a delivery, from 5 to 500 characters. Start with the address on the profile. */
  deliveryAddress?: string;
  /** Prescriptions of the hospital. Up to 5, like `uploadIds`. */
  prescriptionIds?: string[];
  uploadIds?: string[];
}

/** Body of POST /v1/pharmacy/orders/:orderId/substitutes/:substitutionId. Safe to repeat. */
export interface SubstituteAnswer {
  approve: boolean;
}
