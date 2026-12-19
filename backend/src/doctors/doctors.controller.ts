import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import {
  DoctorDirectoryService,
  type DoctorProfile,
  type DoctorSearchResult,
} from './doctor-directory.service.js';

const feeSchema = z.number().int().min(0).max(100_000_000);
const searchSchema = z
  .strictObject({
    text: z.string().trim().max(100).optional(),
    branchId: z.string().min(1).max(50).optional(),
    specialty: z.string().min(1).max(100).optional(),
    mode: z.enum(['in-person', 'video']).optional(),
    language: z.string().min(1).max(50).optional(),
    gender: z.enum(['female', 'male', 'other']).optional(),
    minFeePaise: feeSchema.optional(),
    maxFeePaise: feeSchema.optional(),
  })
  .refine(({ minFeePaise = 0, maxFeePaise = Infinity }) => minFeePaise <= maxFeePaise, {
    path: ['maxFeePaise'],
  });

@Controller('doctors')
export class DoctorsController {
  constructor(private readonly directory: DoctorDirectoryService) {}

  /** A POST, because a typed symptom is health data and addresses end up in access logs. */
  @Post('search')
  @HttpCode(HttpStatus.OK)
  search(
    @Body(new ZodBodyPipe(searchSchema)) { text, ...filters }: z.infer<typeof searchSchema>,
  ): Promise<DoctorSearchResult> {
    return this.directory.search(text, filters);
  }

  @Get(':doctorId')
  profile(@Param('doctorId') doctorId: string): Promise<DoctorProfile> {
    return this.directory.profile(doctorId);
  }
}
