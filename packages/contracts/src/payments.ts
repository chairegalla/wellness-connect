import { z } from 'zod';
import { branchSchema } from './branches';

const branch = branchSchema
  .pick({ branchId: true, name: true, city: true, address: true, phone: true })
  .nullable();
const time = z.iso.datetime({ offset: true });
/** The least that can be paid at a time: the configured minimum, or all that is due if less. */
const minimumPaise = z.number();

/**
 * One try to pay for something. After the checkout has closed, read it again with
 * GET /v1/payments/:paymentId until `status` is no longer `processing`.
 */
export const paymentSchema = z.object({
  paymentId: z.string(),
  purpose: z.enum(['BILL', 'DEPOSIT', 'APPOINTMENT', 'PHARMACY_ORDER']),
  /** The bill, deposit or pharmacy order, or for an appointment the `holdId` of the booking. */
  targetId: z.string(),
  /** Null when the branch is no longer listed. */
  branch,
  amountPaise: z.number(),
  /**
   * `processing`: the gateway has not confirmed it yet. Only `paid` means that the money arrived. A
   * `failed` payment can in rare cases still become `paid`, when the bank confirms it late.
   */
  status: z.enum(['processing', 'paid', 'failed']),
  /** Why it failed: refused by the bank, given up by the patient, or never paid in time. */
  failure: z.enum(['declined', 'cancelled', 'expired']).nullable(),
  /**
   * What became of the money. Null until it is paid.
   * - `pending`: it has arrived, but the hospital system has not confirmed its use yet. Ask again.
   * - `recorded`: it is on the bill, counts towards the deposit, or was used for the pharmacy order.
   * - `booked`: the appointment in `appointmentId` is booked.
   * - `refunded`: it came too late or was not needed, for example because the time was no longer
   *   held or the bill was paid at the branch. All of it goes back to the patient: see `refund`.
   */
  outcome: z.enum(['pending', 'recorded', 'booked', 'refunded']).nullable(),
  /** The booking ID of the appointment this paid for. */
  appointmentId: z.string().nullable(),
  /** For example upi, card, netbanking or wallet. Null until it is paid, or when not known. */
  method: z.string().nullable(),
  startedAt: time,
  paidAt: time.nullable(),
  /**
   * The PDF at GET /v1/payments/:paymentId/receipt: a GST tax invoice, with this payment on it, for
   * a bill with taxable items, and a receipt for anything else. Null when there is none, or none yet.
   */
  document: z.enum(['receipt', 'tax-invoice']).nullable(),
  /**
   * Also there for an appointment or order that was cancelled later on. For an order it can be a
   * part of the amount, for example when an item was out of stock.
   */
  refund: z
    .object({
      amountPaise: z.number(),
      /** `failed` means that the hospital's billing team has to handle it. */
      status: z.enum(['started', 'processed', 'failed']),
      processedAt: time.nullable(),
    })
    .nullable(),
  /**
   * What the gateway's checkout needs. Null unless the payment is waiting for this account to pay:
   * also null when a family member started it. Close the checkout when `expiresAt` is reached, and
   * do not let it retry by itself after a failure: ask the API for a new payment instead.
   */
  checkout: z
    .object({
      gatewayOrderId: z.string(),
      /** The gateway's public key. */
      key: z.string(),
      expiresAt: time,
    })
    .nullable(),
});

/** Response of GET /v1/payments: the latest 100 of one person, newest first, none that failed. */
export const paymentListSchema = z.object({ payments: z.array(paymentSchema) });

export const billSchema = z.object({
  /** The bill number shown to the patient. */
  billId: z.string(),
  kind: z.enum(['outpatient', 'inpatient', 'lab', 'pharmacy']),
  /** Null when the branch is no longer listed. */
  branch,
  /** On the final bill of an inpatient stay. */
  admissionId: z.string().nullable(),
  issuedAt: time,
  status: z.enum(['open', 'part-paid', 'paid']),
  /** Amounts without GST, and the GST on each. */
  lines: z.array(
    z.object({
      description: z.string(),
      amountPaise: z.number(),
      /** 0 for what is exempt from GST. */
      gstPercent: z.number(),
      gstPaise: z.number(),
    }),
  ),
  /** All lines with their GST. */
  totalPaise: z.number(),
  insuranceCoveredPaise: z.number(),
  /** The advance deposits of the stay, which are deducted from this bill. */
  deposits: z.array(z.object({ depositId: z.string(), amountPaise: z.number() })),
  /** Paid so far, in the app and at the branch, without the deposits. */
  paidPaise: z.number(),
  /** What is left for the patient to pay. */
  duePaise: z.number(),
  minimumPaise,
  /** A payment for this bill that is being processed. Until it ends, no other can be started. */
  paymentInProgressId: z.string().nullable(),
});

/** Response of GET /v1/bills, each list newest first. */
export const billListSchema = z.object({
  outstanding: z.array(billSchema),
  paid: z.array(billSchema),
});

/** Response of GET /v1/bills/:billId. */
export const billDetailsSchema = billSchema.extend({
  /** Payments made in the app, newest first. One made at the branch only counts in `paidPaise`. */
  payments: z.array(paymentSchema),
});

/** An advance that the hospital asks for during an inpatient stay. */
export const depositSchema = z.object({
  depositId: z.string(),
  admissionId: z.string(),
  admittedAt: time,
  /** Null when the branch is no longer listed. */
  branch,
  requestedAt: time,
  dueAt: time.nullable(),
  /**
   * `closed`: the final bill of the stay has been issued. It deducts what was paid, and whatever
   * is left to pay is on that bill.
   */
  status: z.enum(['open', 'paid', 'closed']),
  requestedPaise: z.number(),
  paidPaise: z.number(),
  /** What is left to pay. 0 unless the status is `open`. */
  duePaise: z.number(),
  minimumPaise,
  /** A payment for this deposit that is being processed. Until it ends, no other can be started. */
  paymentInProgressId: z.string().nullable(),
  /** Payments made in the app, newest first. */
  payments: z.array(paymentSchema),
});

/**
 * Response of GET /v1/deposits, newest first. The notification about a new one opens
 * `/deposit?id=<depositId>`.
 */
export const depositListSchema = z.object({ deposits: z.array(depositSchema) });

/**
 * Body of POST /v1/payments, which answers with the `Payment` to open the checkout for. Sent again
 * for something this account has begun to pay, it answers with the same payment.
 *
 * Errors: BILL_NOT_FOUND, DEPOSIT_NOT_FOUND, HOLD_NOT_FOUND, NOTHING_DUE, AMOUNT_TOO_LOW,
 * AMOUNT_TOO_HIGH, HOLD_EXPIRED, ORDER_NOT_FOUND, ORDER_NOT_PAYABLE (given up or cancelled),
 * PAYMENT_IN_PROGRESS and PAYMENTS_UNAVAILABLE, when the gateway cannot be reached.
 */
export type NewPayment =
  | {
      purpose: 'BILL' | 'DEPOSIT';
      /** The `billId` or `depositId`. */
      targetId: string;
      /** From `minimumPaise` to `duePaise`. */
      amountPaise: number;
    }
  | {
      /** Pays for a slot that is held, at its price: the answer `awaiting-payment` to a booking. */
      purpose: 'APPOINTMENT';
      /** The `holdId`. */
      targetId: string;
    }
  | {
      /** Pays the `duePaise` of a pharmacy order. */
      purpose: 'PHARMACY_ORDER';
      /** The `orderId`. */
      targetId: string;
    };

/** Comes with the errors AMOUNT_TOO_LOW and AMOUNT_TOO_HIGH: what can be paid right now. */
export const amountRefusedSchema = z.object({ minimumPaise, duePaise: z.number() });

/**
 * Comes with the error PAYMENT_IN_PROGRESS: show this payment instead. Null when it was only just
 * started, so that trying again is best.
 *
 * When the patient closes the checkout without paying, send POST /v1/payments/:paymentId/cancel,
 * without a body, so that they can start again. It answers with the `Payment`, which is still
 * `processing` if the bank is already working on it.
 */
export const paymentInProgressSchema = z.object({ paymentId: z.string().nullable() });

export type Payment = z.infer<typeof paymentSchema>;
export type PaymentList = z.infer<typeof paymentListSchema>;
export type Bill = z.infer<typeof billSchema>;
export type BillList = z.infer<typeof billListSchema>;
export type BillDetails = z.infer<typeof billDetailsSchema>;
export type Deposit = z.infer<typeof depositSchema>;
export type DepositList = z.infer<typeof depositListSchema>;
