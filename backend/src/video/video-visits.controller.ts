import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { ProfileScoped } from '../auth/profile-access.guard.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { CurrentViewer, type Viewer } from '../records/record-access.service.js';
import { PatientVisitsService } from './patient-visits.service.js';

const consentSchema = z.strictObject({ textVersion: z.string().min(1).max(20) });

/** The video consultations of the patient or family member the request is about. */
@Controller('video-visits/:appointmentId')
@ProfileScoped()
export class VideoVisitsController {
  constructor(private readonly visits: PatientVisitsService) {}

  @Get()
  get(@CurrentViewer() viewer: Viewer, @Param('appointmentId') appointmentId: string) {
    return this.visits.get(viewer, appointmentId);
  }

  @Post('consent')
  @HttpCode(HttpStatus.OK)
  consent(
    @CurrentViewer() viewer: Viewer,
    @Param('appointmentId') appointmentId: string,
    @Body(new ZodBodyPipe(consentSchema)) { textVersion }: z.infer<typeof consentSchema>,
  ) {
    return this.visits.consent(viewer, appointmentId, textVersion);
  }

  @Post('join')
  @HttpCode(HttpStatus.OK)
  join(@CurrentViewer() viewer: Viewer, @Param('appointmentId') appointmentId: string) {
    return this.visits.join(viewer, appointmentId);
  }
}
