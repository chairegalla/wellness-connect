import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { RecordsModule } from '../records/records.module.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import { CartService } from './cart.service.js';
import { CatalogService } from './catalog.service.js';
import { OrderBalanceService } from './order-balance.service.js';
import { OrderDeskService } from './order-desk.service.js';
import { OrderNoticeService } from './order-notice.service.js';
import { OrderSyncService } from './order-sync.service.js';
import { OrderTimeoutService } from './order-timeout.service.js';
import { OrderViewService } from './order-view.service.js';
import { OrdersService } from './orders.service.js';
import { PharmacyDirectoryService } from './pharmacy-directory.service.js';
import { PHARMACY_QUEUE, PharmacyJobs } from './pharmacy-jobs.js';
import { PharmacyController } from './pharmacy.controller.js';
import { PharmacyProcessor } from './pharmacy.processor.js';
import { PrescriptionUploadService } from './prescription-upload.service.js';

/**
 * Medicine orders. A payment for one goes through `CheckoutModule`, which needs the orders to know
 * what is due and to use the money. The deletion of an account needs them to cancel what is open.
 */
@Module({
  imports: [
    AuthModule,
    NotificationsModule,
    PaymentsModule,
    RecordsModule,
    UploadsModule,
    BullModule.registerQueue({ name: PHARMACY_QUEUE }),
  ],
  controllers: [PharmacyController],
  providers: [
    PharmacyDirectoryService,
    CatalogService,
    CartService,
    PrescriptionUploadService,
    OrdersService,
    OrderViewService,
    OrderBalanceService,
    OrderNoticeService,
    OrderSyncService,
    OrderDeskService,
    OrderTimeoutService,
    PharmacyJobs,
    PharmacyProcessor,
  ],
  exports: [OrderBalanceService, OrderDeskService],
})
export class PharmacyModule {}
