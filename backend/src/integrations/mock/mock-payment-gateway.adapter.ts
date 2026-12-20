import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError } from '../ports/common.js';
import {
  PaymentGateway,
  type GatewayEvent,
  type GatewayOrder,
  type GatewayOrderRequest,
  type GatewayPayment,
  type Refund,
  type RefundRequest,
} from '../ports/payment-gateway.port.js';

/** Signs mock webhooks. It is public on purpose: the mock gateway handles no real money. */
export const MOCK_WEBHOOK_SECRET = 'mock-webhook-secret';

export function signMockWebhook(rawBody: string): string {
  return createHmac('sha256', MOCK_WEBHOOK_SECRET).update(rawBody).digest('hex');
}

interface MockEvent {
  event: string;
  payload: { payment?: GatewayPayment; refund?: Refund };
}

function signedEvent(event: string, payload: MockEvent['payload']) {
  const rawBody = JSON.stringify({ event, payload } satisfies MockEvent);
  return { rawBody, signature: signMockWebhook(rawBody) };
}

@Injectable()
export class MockPaymentGatewayAdapter implements PaymentGateway {
  readonly checkoutKey = 'mock-checkout-key';
  readonly signatureHeader = 'x-mock-signature';

  /** Orders by idempotency key, so a retried request returns the first order. */
  protected readonly orders = new Map<string, GatewayOrder>();
  protected readonly payments = new Map<string, GatewayPayment>();
  /** Refunds by idempotency key. */
  protected readonly refunds = new Map<string, Refund>();

  async createOrder(request: GatewayOrderRequest): Promise<GatewayOrder> {
    const existing = this.orders.get(request.idempotencyKey);
    if (existing) return existing;
    const order: GatewayOrder = {
      gatewayOrderId: `order_mock_${randomUUID()}`,
      amountPaise: request.amountPaise,
      currency: request.currency,
      createdAt: new Date().toISOString(),
    };
    this.orders.set(request.idempotencyKey, order);
    return order;
  }

  verifyWebhookSignature(rawBody: string, signature: string): boolean {
    const expected = Buffer.from(signMockWebhook(rawBody), 'hex');
    const given = Buffer.from(signature, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  readWebhook(rawBody: string): GatewayEvent | null {
    const { event, payload } = JSON.parse(rawBody) as MockEvent;
    if (event.startsWith('payment.') && payload.payment) {
      return { type: 'payment', gatewayOrderId: payload.payment.gatewayOrderId };
    }
    if (event.startsWith('refund.') && payload.refund) {
      return { type: 'refund', refundId: payload.refund.refundId };
    }
    return null;
  }

  async listOrderPayments(gatewayOrderId: string): Promise<GatewayPayment[]> {
    return [...this.payments.values()].filter(
      (payment) => payment.gatewayOrderId === gatewayOrderId,
    );
  }

  async getPayment(gatewayPaymentId: string): Promise<GatewayPayment | null> {
    return this.payments.get(gatewayPaymentId) ?? null;
  }

  async createRefund(request: RefundRequest): Promise<Refund> {
    const existing = this.refunds.get(request.idempotencyKey);
    if (existing) return existing;
    const payment = this.payments.get(request.gatewayPaymentId);
    if (!payment) throw new PortError('NOT_FOUND', `Payment ${request.gatewayPaymentId} not found`);
    if (payment.status !== 'captured') {
      throw new PortError('REJECTED', 'Only a captured payment can be refunded');
    }
    if (request.amountPaise > payment.amountPaise) {
      throw new PortError('REJECTED', 'Refund is more than the payment');
    }
    const refund: Refund = {
      refundId: `rfnd_mock_${randomUUID()}`,
      gatewayPaymentId: request.gatewayPaymentId,
      amountPaise: request.amountPaise,
      status: 'pending',
    };
    this.refunds.set(request.idempotencyKey, refund);
    return refund;
  }

  /**
   * Test and local-development helper, not part of the port: acts as if the patient finished
   * checkout, and returns the webhook the gateway would send, signed with the mock secret.
   */
  simulatePayment(
    gatewayOrderId: string,
    outcome: Partial<Pick<GatewayPayment, 'status' | 'method' | 'amountPaise'>> = {},
  ): { payment: GatewayPayment; rawBody: string; signature: string } {
    const order = [...this.orders.values()].find((item) => item.gatewayOrderId === gatewayOrderId);
    if (!order) throw new PortError('NOT_FOUND', `Order ${gatewayOrderId} not found`);
    const payment: GatewayPayment = {
      gatewayPaymentId: `pay_mock_${randomUUID()}`,
      gatewayOrderId,
      amountPaise: outcome.amountPaise ?? order.amountPaise,
      status: outcome.status ?? 'captured',
      method: outcome.method ?? 'upi',
      ...(outcome.status === 'failed' ? {} : { paidAt: new Date().toISOString() }),
    };
    this.payments.set(payment.gatewayPaymentId, payment);
    return { payment, ...signedEvent(`payment.${payment.status}`, { payment }) };
  }

  hasOrder(gatewayOrderId: string): boolean {
    return [...this.orders.values()].some((order) => order.gatewayOrderId === gatewayOrderId);
  }

  /** The same kind of helper: the bank finishes a payment that was still on its way. */
  simulatePaymentResult(gatewayPaymentId: string, status: GatewayPayment['status']) {
    const payment = { ...this.payments.get(gatewayPaymentId)!, status };
    this.payments.set(gatewayPaymentId, payment);
    return signedEvent(`payment.${status}`, { payment });
  }

  /** The same kind of helper: the bank finishes, or refuses, a refund. */
  simulateRefundResult(refundId: string, status: 'processed' | 'failed') {
    const [key, found] = [...this.refunds].find(([, item]) => item.refundId === refundId)!;
    const refund: Refund = { ...found, status };
    this.refunds.set(key, refund);
    return signedEvent(`refund.${status}`, { refund });
  }

  async getRefund(refundId: string): Promise<Refund | null> {
    return [...this.refunds.values()].find((refund) => refund.refundId === refundId) ?? null;
  }
}
