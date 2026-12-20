import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type {
  GatewayOrder,
  GatewayOrderRequest,
  PaymentGateway,
} from '../ports/payment-gateway.port.js';
import { expectPortError, type Setup } from './helpers.js';

export interface PaymentGatewayContractSetup {
  adapter: PaymentGateway;
  /** Signs a webhook body the way the gateway does (with the sandbox's test secret for a real gateway). */
  signWebhook: (rawBody: string) => string;
  /** The body of a webhook about a payment for this order, as the gateway sends it. */
  paymentWebhook: (order: GatewayOrder) => string;
  /** Completes checkout for an order and returns the captured payment's ID. */
  capturePayment: (order: GatewayOrder) => Promise<string>;
}

export function describePaymentGatewayContract(
  label: string,
  setup: Setup<PaymentGatewayContractSetup>,
): void {
  describe(`PaymentGateway contract: ${label}`, () => {
    let ctx: PaymentGatewayContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    function orderRequest(amountPaise = 50_000): GatewayOrderRequest {
      const attempt = randomUUID();
      return { amountPaise, currency: 'INR', receipt: attempt, idempotencyKey: attempt };
    }

    async function capturedPayment() {
      const order = await ctx.adapter.createOrder(orderRequest());
      return { order, paymentId: await ctx.capturePayment(order) };
    }

    it('creates an order for the amount in paise', async () => {
      const order = await ctx.adapter.createOrder(orderRequest(12_345));

      expect(order).toMatchObject({ amountPaise: 12_345, currency: 'INR' });
      expect(order.gatewayOrderId).toBeTruthy();
    });

    it('returns the same order when a request is retried with the same idempotency key', async () => {
      const request = orderRequest();

      const first = await ctx.adapter.createOrder(request);
      await expect(ctx.adapter.createOrder(request)).resolves.toEqual(first);
    });

    it('accepts a correctly signed webhook and rejects a tampered or badly signed one', () => {
      const body = JSON.stringify({ event: 'payment.captured', payload: { amount: 50000 } });
      const signature = ctx.signWebhook(body);

      expect(ctx.adapter.verifyWebhookSignature(body, signature)).toBe(true);
      expect(ctx.adapter.verifyWebhookSignature(body.replace('50000', '5'), signature)).toBe(false);
      expect(ctx.adapter.verifyWebhookSignature(body, 'not-a-signature')).toBe(false);
      expect(ctx.adapter.verifyWebhookSignature(body, '')).toBe(false);
    });

    it('names the key and the signature header that checkout and webhooks need', () => {
      expect(ctx.adapter.checkoutKey).toBeTruthy();
      expect(ctx.adapter.signatureHeader).toMatch(/^[a-z-]+$/);
    });

    it('reads which order a webhook is about, and null from any other event', async () => {
      const order = await ctx.adapter.createOrder(orderRequest());

      expect(ctx.adapter.readWebhook(ctx.paymentWebhook(order))).toEqual({
        type: 'payment',
        gatewayOrderId: order.gatewayOrderId,
      });
      const other = JSON.stringify({ event: 'invoice.paid', payload: {} });
      expect(ctx.adapter.readWebhook(other)).toBeNull();
    });

    it('lists the payments of an order', async () => {
      const { order, paymentId } = await capturedPayment();
      const unpaid = await ctx.adapter.createOrder(orderRequest());

      await expect(ctx.adapter.listOrderPayments(order.gatewayOrderId)).resolves.toEqual([
        expect.objectContaining({
          gatewayPaymentId: paymentId,
          amountPaise: order.amountPaise,
          status: 'captured',
          paidAt: expect.any(String),
        }),
      ]);
      await expect(ctx.adapter.listOrderPayments(unpaid.gatewayOrderId)).resolves.toEqual([]);
    });

    it('reads back a captured payment, and null for an unknown one', async () => {
      const { order, paymentId } = await capturedPayment();

      await expect(ctx.adapter.getPayment(paymentId)).resolves.toMatchObject({
        gatewayOrderId: order.gatewayOrderId,
        amountPaise: order.amountPaise,
        status: 'captured',
      });
      await expect(ctx.adapter.getPayment('pay_does_not_exist')).resolves.toBeNull();
    });

    it('refunds part of a captured payment once per idempotency key', async () => {
      const { paymentId } = await capturedPayment();
      const request = {
        gatewayPaymentId: paymentId,
        amountPaise: 10_000,
        idempotencyKey: randomUUID(),
      };

      const refund = await ctx.adapter.createRefund(request);
      expect(refund).toMatchObject({ gatewayPaymentId: paymentId, amountPaise: 10_000 });
      await expect(ctx.adapter.createRefund(request)).resolves.toEqual(refund);
      await expect(ctx.adapter.getRefund(refund.refundId)).resolves.toEqual(refund);
    });

    it('rejects a refund larger than the payment', async () => {
      const { order, paymentId } = await capturedPayment();

      await expectPortError(
        ctx.adapter.createRefund({
          gatewayPaymentId: paymentId,
          amountPaise: order.amountPaise + 1,
          idempotencyKey: randomUUID(),
        }),
        'REJECTED',
      );
    });
  });
}
