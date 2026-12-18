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

/**
 * Hosted checkout (Razorpay by default). A payment counts as paid only after a webhook whose
 * signature passes `verifyWebhookSignature`.
 */
export abstract class PaymentGateway {
  abstract createOrder(request: GatewayOrderRequest): Promise<GatewayOrder>;

  /** Checks the signature against the exact raw request body, before any JSON parsing. */
  abstract verifyWebhookSignature(rawBody: string, signature: string): boolean;

  abstract getPayment(gatewayPaymentId: string): Promise<GatewayPayment | null>;

  abstract createRefund(request: RefundRequest): Promise<Refund>;

  abstract getRefund(refundId: string): Promise<Refund | null>;
}
