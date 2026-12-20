import {
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/public.decorator.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import { PaymentJobs } from './payment-jobs.js';

/**
 * Where the payment gateway reports news. A webhook changes nothing by itself: it starts a job that
 * asks the gateway, so a repeated, late or unknown one is harmless.
 */
@Controller('payments/webhook')
export class WebhookController {
  private readonly logger = new Logger(WebhookController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: PaymentGateway,
    private readonly jobs: PaymentJobs,
  ) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  async receive(@Req() request: RawBodyRequest<Request>): Promise<void> {
    const signature = request.get(this.gateway.signatureHeader) ?? '';
    const rawBody = request.rawBody?.toString('utf8') ?? '';
    if (!this.gateway.verifyWebhookSignature(rawBody, signature)) {
      this.logger.warn('Security: a payment webhook with a wrong signature was refused');
      throw apiError(HttpStatus.UNAUTHORIZED, 'INVALID_SIGNATURE', 'The signature is not valid.');
    }
    const event = this.gateway.readWebhook(rawBody);
    // If a job cannot be added, the error makes the gateway send the webhook again.
    if (event?.type === 'payment') {
      const { gatewayOrderId } = event;
      const attempt = await this.prisma.paymentAttempt.findUnique({ where: { gatewayOrderId } });
      if (attempt) await this.jobs.addNews('check', attempt.id);
      else this.logger.warn({ gatewayOrderId }, 'Payment webhook for an unknown order');
    } else if (event) {
      const { refundId: gatewayRefundId } = event;
      const refund = await this.prisma.refund.findUnique({ where: { gatewayRefundId } });
      if (refund) await this.jobs.addNews('refund', refund.id);
      else this.logger.warn({ gatewayRefundId }, 'Refund webhook for an unknown refund');
    }
  }
}
