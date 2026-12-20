import type { IsoDateTime, Paise } from './common.js';

export interface GatewayOrderRequest {
  amountPaise: Paise;
  currency: 'INR';
  /** The backend's own payment-attempt ID, shown in the gateway dashboard. */
  receipt: string;
  /** One key per payment attempt (design decision 15), so retries never create a second order. */
  idempotencyKey: string;
}

export interface GatewayOrder {
  gatewayOrderId: string;
  amountPaise: Paise;
  currency: 'INR';
  createdAt: IsoDateTime;
}

export interface GatewayPayment {
  gatewayPaymentId: string;
  gatewayOrderId: string;
  amountPaise: Paise;
  status: 'created' | 'authorized' | 'captured' | 'failed' | 'refunded';
  method?: 'upi' | 'card' | 'netbanking' | 'wallet';
  /** When the money was taken. */
  paidAt?: IsoDateTime;
}

export interface RefundRequest {
  gatewayPaymentId: string;
  amountPaise: Paise;
  idempotencyKey: string;
}

export interface Refund {
  refundId: string;
  gatewayPaymentId: string;
  amountPaise: Paise;
  status: 'pending' | 'processed' | 'failed';
}

/** What a webhook is about. The details are then read from the gateway, not from the webhook. */
export type GatewayEvent =
  { type: 'payment'; gatewayOrderId: string } | { type: 'refund'; refundId: string };

/**
 * Hosted checkout (Razorpay by default). A payment counts as paid only once the gateway itself
 * says so, through `listOrderPayments`. Webhooks only tell the backend when to ask.
 */
export abstract class PaymentGateway {
  /** The public key that the checkout in the app needs. Not a secret. */
  abstract readonly checkoutKey: string;

  /** The request header with a webhook's signature. */
  abstract readonly signatureHeader: string;

  abstract createOrder(request: GatewayOrderRequest): Promise<GatewayOrder>;

  /** Checks the signature against the exact raw request body, before any JSON parsing. */
  abstract verifyWebhookSignature(rawBody: string, signature: string): boolean;

  /**
   * What a webhook with a correct signature is about. Null for anything else than a payment for an
   * order or a refund.
   */
  abstract readWebhook(rawBody: string): GatewayEvent | null;

  /** Every try to pay this order, also those that failed. */
  abstract listOrderPayments(gatewayOrderId: string): Promise<GatewayPayment[]>;

  abstract getPayment(gatewayPaymentId: string): Promise<GatewayPayment | null>;

  abstract createRefund(request: RefundRequest): Promise<Refund>;

  abstract getRefund(refundId: string): Promise<Refund | null>;
}
