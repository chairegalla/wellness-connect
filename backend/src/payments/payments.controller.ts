import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  StreamableFile,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import { CurrentProfile, ProfileScoped } from '../auth/profile-access.guard.js';
import { FromRequest, type RequestInfo } from '../auth/request-info.js';
import type { SignedIn } from '../auth/session.service.js';
import { uuidPipe } from '../config/uuid.pipe.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { PaymentService, type PaymentDetails } from './payment.service.js';
import { ReceiptService } from './receipt.service.js';

const targetId = z.string().min(1).max(100);
const paymentSchema = z.discriminatedUnion('purpose', [
  z.strictObject({
    purpose: z.enum(['BILL', 'DEPOSIT']),
    targetId,
    amountPaise: z.int32().positive(),
  }),
  // The price of an appointment or an order is never up to the app.
  z.strictObject({ purpose: z.enum(['APPOINTMENT', 'PHARMACY_ORDER']), targetId }),
]);

/** Payments for the patient or family member the request is about. */
@Controller('payments')
@ProfileScoped()
export class PaymentsController {
  constructor(
    private readonly payments: PaymentService,
    private readonly receipts: ReceiptService,
  ) {}

  @Get()
  async list(@CurrentUser() { accountId }: SignedIn, @CurrentProfile() profileId: string) {
    return { payments: await this.payments.list({ accountId, profileId }) };
  }

  @Post()
  start(
    @CurrentUser() { accountId }: SignedIn,
    @CurrentProfile() profileId: string,
    @Body(new ZodBodyPipe(paymentSchema)) body: z.infer<typeof paymentSchema>,
  ): Promise<PaymentDetails> {
    return this.payments.start({ accountId, profileId }, body);
  }

  @Get(':paymentId')
  get(
    @CurrentUser() { accountId }: SignedIn,
    @CurrentProfile() profileId: string,
    @Param('paymentId', uuidPipe) paymentId: string,
  ): Promise<PaymentDetails> {
    return this.payments.get({ accountId, profileId }, paymentId);
  }

  @Post(':paymentId/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() { accountId }: SignedIn,
    @CurrentProfile() profileId: string,
    @Param('paymentId', uuidPipe) paymentId: string,
  ): Promise<PaymentDetails> {
    return this.payments.cancel({ accountId, profileId }, paymentId);
  }

  @Get(':paymentId/receipt')
  @Header('Cache-Control', 'no-store')
  async receipt(
    @CurrentUser() { accountId }: SignedIn,
    @CurrentProfile() profileId: string,
    @Param('paymentId', uuidPipe) paymentId: string,
    @FromRequest() info: RequestInfo,
  ): Promise<StreamableFile> {
    const { fileName, data } = await this.receipts.get({ accountId, profileId }, paymentId, info);
    return new StreamableFile(data, {
      type: 'application/pdf',
      disposition: `attachment; filename="${fileName}"`,
    });
  }
}
