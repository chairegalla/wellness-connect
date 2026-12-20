import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PharmacyModule } from '../pharmacy/pharmacy.module.js';
import { BillService } from './bill.service.js';
import { BillsController } from './bills.controller.js';
import { DepositService } from './deposit.service.js';
import { DepositsController } from './deposits.controller.js';
import { PayableService } from './payable.service.js';
import { PAYMENT_QUEUE, PaymentJobs } from './payment-jobs.js';
import { PaymentNoticeService } from './payment-notice.service.js';
import { PaymentProcessor } from './payment.processor.js';
import { PaymentService } from './payment.service.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsModule } from './payments.module.js';
import { ReceiptService } from './receipt.service.js';
import { RefundStatusService } from './refund-status.service.js';
import { SettlementService } from './settlement.service.js';
import { WebhookController } from './webhook.controller.js';

/**
 * Bills and online payment. Apart from `PaymentsModule`, which has the refunds: appointments need
 * those, and a payment in turn needs the appointments to book a slot. It is the same for orders.
 */
@Module({
  imports: [
    AuthModule,
    AppointmentsModule,
    PaymentsModule,
    NotificationsModule,
    PharmacyModule,
    BullModule.registerQueue({ name: PAYMENT_QUEUE }),
  ],
  controllers: [BillsController, DepositsController, WebhookController, PaymentsController],
  providers: [
    BillService,
    DepositService,
    PayableService,
    PaymentService,
    PaymentJobs,
    PaymentNoticeService,
    PaymentProcessor,
    ReceiptService,
    RefundStatusService,
    SettlementService,
  ],
})
export class CheckoutModule {}
