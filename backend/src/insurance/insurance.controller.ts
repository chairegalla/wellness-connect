import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';
import { ProfileScoped } from '../auth/profile-access.guard.js';
import { NoStoreInterceptor } from '../config/no-store.interceptor.js';
import { uuidPipe } from '../config/uuid.pipe.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { CurrentViewer, type Viewer } from '../records/record-access.service.js';
import { optionalFiles, requiredFiles, UploadInterceptor, type Upload } from '../uploads/upload.js';
import { ClaimsService } from './claims.service.js';
import { InsuranceDirectoryService } from './insurance-directory.service.js';
import { PoliciesService, type Card } from './policies.service.js';

const text = (max: number) => z.string().trim().min(1).max(max);
/** PostgreSQL writes IDs in lower case, and they are compared as text here. */
const id = z.uuid().toLowerCase();

const fields = {
  insurerId: text(100),
  policyNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9/ .-]{3,49}$/),
  holderName: text(200),
  validFrom: z.iso.date(),
  validTo: z.iso.date(),
};
const newSchema = z.strictObject({ ...fields, id });
const updateSchema = z.strictObject(fields).partial();
const documentSchema = z.strictObject({ id, documentType: text(100) });

/** The insurance policies and claims of the patient or family member the request is about. */
@Controller('insurance')
@ProfileScoped()
@UseInterceptors(NoStoreInterceptor)
export class InsuranceController {
  constructor(
    private readonly directory: InsuranceDirectoryService,
    private readonly policies: PoliciesService,
    private readonly claims: ClaimsService,
  ) {}

  @Get('insurers')
  listInsurers() {
    return this.directory.listInsurers();
  }

  @Get('policies')
  listPolicies(@CurrentViewer() viewer: Viewer) {
    return this.policies.list(viewer);
  }

  @Post('policies')
  @UseInterceptors(UploadInterceptor('front', 'back'))
  addPolicy(
    @CurrentViewer() viewer: Viewer,
    @Body(new ZodBodyPipe(newSchema)) body: z.infer<typeof newSchema>,
    @UploadedFiles(requiredFiles('front', 'back')) card: Card,
  ) {
    return this.policies.add(viewer, body, card);
  }

  @Get('policies/:policyId')
  getPolicy(@CurrentViewer() viewer: Viewer, @Param('policyId', uuidPipe) policyId: string) {
    return this.policies.get(viewer, policyId);
  }

  @Patch('policies/:policyId')
  @UseInterceptors(UploadInterceptor('front', 'back'))
  updatePolicy(
    @CurrentViewer() viewer: Viewer,
    @Param('policyId', uuidPipe) policyId: string,
    @Body(new ZodBodyPipe(updateSchema)) body: z.infer<typeof updateSchema>,
    @UploadedFiles(optionalFiles('front', 'back')) card: Partial<Card>,
  ) {
    return this.policies.update(viewer, policyId, body, card);
  }

  @Get('claims')
  listClaims(@CurrentViewer() viewer: Viewer) {
    return this.claims.list(viewer);
  }

  @Get('claims/:claimId')
  getClaim(@CurrentViewer() viewer: Viewer, @Param('claimId') claimId: string) {
    return this.claims.get(viewer, claimId);
  }

  @Post('claims/:claimId/documents')
  @UseInterceptors(UploadInterceptor('file'))
  uploadDocument(
    @CurrentViewer() viewer: Viewer,
    @Param('claimId') claimId: string,
    @Body(new ZodBodyPipe(documentSchema)) body: z.infer<typeof documentSchema>,
    @UploadedFiles(requiredFiles('file')) { file }: { file: Upload },
  ) {
    return this.claims.upload(viewer, claimId, body, file);
  }
}
