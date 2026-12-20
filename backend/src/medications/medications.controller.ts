import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';
import { CurrentProfile, ProfileScoped } from '../auth/profile-access.guard.js';
import { NoStoreInterceptor } from '../config/no-store.interceptor.js';
import { uuidPipe } from '../config/uuid.pipe.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { CurrentViewer, type Viewer } from '../records/record-access.service.js';
import { DoseService } from './dose.service.js';
import { MedicationsService } from './medications.service.js';
import { PrescriptionImportService } from './prescription-import.service.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const units = z.number().max(100_000).multipleOf(0.01);
/** PostgreSQL writes IDs in lower case, and they are compared as text here. */
const id = z.uuid().toLowerCase();
const time = z.iso.datetime({ offset: true });

const fields = {
  name: text(200),
  dosage: text(100),
  frequency: text(100),
  doseTimes: z
    .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/))
    .max(12)
    .transform((times) => [...new Set(times)].sort()),
  instructions: text(500).nullable().optional(),
  startDate: z.iso.date(),
  endDate: z.iso.date().nullable().optional(),
  unitsPerDose: units.positive().nullable().optional(),
  unitsRemaining: units.nonnegative().nullable().optional(),
};
const confirmAllergyMatch = z.boolean().default(false);

const newSchema = z
  .strictObject({ ...fields, id, confirmAllergyMatch })
  .refine(({ startDate, endDate }) => !endDate || endDate >= startDate, { path: ['endDate'] });
const updateSchema = z
  .strictObject({ ...fields })
  .partial()
  .extend({ confirmAllergyMatch });
const importSchema = z.strictObject({ prescriptionId: text(100), confirmAllergyMatch });
const dosesSchema = z.strictObject({
  doses: z
    .array(
      z.strictObject({
        medicationId: id,
        scheduledAt: time,
        status: z.enum(['taken', 'skipped', 'missed']),
        recordedAt: time,
      }),
    )
    .min(1)
    .max(200),
});

/** The medicines of the patient or family member the request is about, and the doses they took. */
@Controller('medications')
@ProfileScoped()
@UseInterceptors(NoStoreInterceptor)
export class MedicationsController {
  constructor(
    private readonly medications: MedicationsService,
    private readonly prescriptions: PrescriptionImportService,
    private readonly doses: DoseService,
  ) {}

  @Get()
  list(@CurrentProfile() profileId: string) {
    return this.medications.list(profileId);
  }

  @Post()
  add(
    @CurrentViewer() viewer: Viewer,
    @Body(new ZodBodyPipe(newSchema)) body: z.infer<typeof newSchema>,
  ) {
    return this.medications.add(viewer, body);
  }

  @Post('from-prescription')
  @HttpCode(HttpStatus.OK)
  addFromPrescription(
    @CurrentViewer() viewer: Viewer,
    @Body(new ZodBodyPipe(importSchema)) body: z.infer<typeof importSchema>,
  ) {
    return this.prescriptions.add(viewer, body.prescriptionId, body.confirmAllergyMatch);
  }

  @Get('doses')
  listDoses(@CurrentProfile() profileId: string) {
    return this.doses.list(profileId);
  }

  @Post('doses')
  @HttpCode(HttpStatus.OK)
  syncDoses(
    @CurrentProfile() profileId: string,
    @Body(new ZodBodyPipe(dosesSchema)) { doses }: z.infer<typeof dosesSchema>,
  ) {
    return this.doses.sync(profileId, doses);
  }

  @Patch(':medicationId')
  update(
    @CurrentViewer() viewer: Viewer,
    @Param('medicationId', uuidPipe) medicationId: string,
    @Body(new ZodBodyPipe(updateSchema)) body: z.infer<typeof updateSchema>,
  ) {
    return this.medications.update(viewer, medicationId, body);
  }

  @Delete(':medicationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentViewer() viewer: Viewer, @Param('medicationId', uuidPipe) medicationId: string) {
    return this.medications.remove(viewer, medicationId);
  }
}
