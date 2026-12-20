import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import { CurrentProfile, ProfileScoped } from '../auth/profile-access.guard.js';
import type { SignedIn } from '../auth/session.service.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { AlternativeService } from './alternative.service.js';
import { AppointmentListService } from './appointment-list.service.js';
import { BookingService, type BookingResult } from './booking.service.js';
import { ChangeService } from './change.service.js';
import { HospitalChangeService } from './hospital-change.service.js';

const bookingSchema = z.strictObject({
  doctorId: z.string().min(1).max(50),
  branchId: z.string().min(1).max(50),
  mode: z.enum(['in-person', 'video']),
  slotId: z.string().min(1).max(100),
  payment: z.enum(['now', 'at-branch']).default('at-branch'),
});

const rescheduleSchema = bookingSchema.pick({ branchId: true, slotId: true });

const acceptSchema = z.strictObject({ startsAt: z.iso.datetime({ offset: true }) });

/** The appointments of the patient or family member the request is about. */
@Controller('appointments')
@ProfileScoped()
export class AppointmentsController {
  constructor(
    private readonly appointments: AppointmentListService,
    private readonly booking: BookingService,
    private readonly changes: ChangeService,
    private readonly hospitalChanges: HospitalChangeService,
    private readonly alternatives: AlternativeService,
  ) {}

  @Get()
  list(@CurrentProfile() profileId: string) {
    return this.appointments.list(profileId);
  }

  @Post()
  book(
    @CurrentUser() user: SignedIn,
    @CurrentProfile() profileId: string,
    @Body(new ZodBodyPipe(bookingSchema)) body: z.infer<typeof bookingSchema>,
  ): Promise<BookingResult> {
    return this.booking.book(user.accountId, profileId, body);
  }

  @Get(':appointmentId/alternatives')
  findAlternatives(
    @CurrentProfile() profileId: string,
    @Param('appointmentId') appointmentId: string,
  ) {
    return this.alternatives.find(profileId, appointmentId);
  }

  @Post(':appointmentId/accept')
  @HttpCode(HttpStatus.OK)
  accept(
    @CurrentUser() user: SignedIn,
    @CurrentProfile() profileId: string,
    @Param('appointmentId') appointmentId: string,
    @Body(new ZodBodyPipe(acceptSchema)) { startsAt }: z.infer<typeof acceptSchema>,
  ) {
    return this.hospitalChanges.accept(user.accountId, profileId, appointmentId, startsAt);
  }

  @Post(':appointmentId/reschedule')
  @HttpCode(HttpStatus.OK)
  reschedule(
    @CurrentUser() user: SignedIn,
    @CurrentProfile() profileId: string,
    @Param('appointmentId') appointmentId: string,
    @Body(new ZodBodyPipe(rescheduleSchema)) body: z.infer<typeof rescheduleSchema>,
  ) {
    return this.changes.reschedule(user.accountId, profileId, appointmentId, body);
  }

  @Post(':appointmentId/in-person')
  @HttpCode(HttpStatus.OK)
  toInPerson(
    @CurrentUser() user: SignedIn,
    @CurrentProfile() profileId: string,
    @Param('appointmentId') appointmentId: string,
    @Body(new ZodBodyPipe(rescheduleSchema)) body: z.infer<typeof rescheduleSchema>,
  ) {
    return this.changes.toInPerson(user.accountId, profileId, appointmentId, body);
  }

  @Post(':appointmentId/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @CurrentUser() user: SignedIn,
    @CurrentProfile() profileId: string,
    @Param('appointmentId') appointmentId: string,
  ) {
    return this.changes.cancel(user.accountId, profileId, appointmentId);
  }
}
