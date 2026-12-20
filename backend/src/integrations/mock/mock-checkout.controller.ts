import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../../auth/public.decorator.js';
import { ZodBodyPipe } from '../../config/zod-body.pipe.js';
import { MockPaymentGatewayAdapter } from './mock-payment-gateway.adapter.js';

const resultSchema = z.strictObject({ result: z.enum(['captured', 'failed', 'created']) });

/**
 * Stands in for the gateway's checkout in local development: says how the payment of an order
 * ended, or that it is still on its way. Only there when the mock is used.
 */
@Controller('mock-checkout')
export class MockCheckoutController {
  constructor(private readonly gateway: MockPaymentGatewayAdapter) {}

  @Public()
  @Post(':gatewayOrderId')
  @HttpCode(HttpStatus.NO_CONTENT)
  pay(
    @Param('gatewayOrderId') gatewayOrderId: string,
    @Body(new ZodBodyPipe(resultSchema)) { result }: z.infer<typeof resultSchema>,
  ): void {
    if (!this.gateway.hasOrder(gatewayOrderId)) throw new NotFoundException();
    this.gateway.simulatePayment(gatewayOrderId, { status: result });
  }
}
