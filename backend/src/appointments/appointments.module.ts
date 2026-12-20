import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { AppointmentListService } from './appointment-list.service.js';
import { AppointmentsController } from './appointments.controller.js';
import { BookingService } from './booking.service.js';
import { HoldProcessor } from './hold.processor.js';
import { HOLD_QUEUE, HoldService } from './hold.service.js';

@Module({
  imports: [AuthModule, PaymentsModule, BullModule.registerQueue({ name: HOLD_QUEUE })],
  controllers: [AppointmentsController],
  providers: [AppointmentListService, BookingService, HoldService, HoldProcessor],
  exports: [HoldService],
})
export class AppointmentsModule {}
