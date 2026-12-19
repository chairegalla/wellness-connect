import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../config/api-error.js';
import { requireEnv } from '../config/env.js';
import {
  HisPatientPort,
  type HisPatient,
  type NewHisPatient,
} from '../integrations/ports/his-patient.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';

/** How the hospital's genders are stored in the app's database. */
export const GENDER = { female: 'FEMALE', male: 'MALE', other: 'OTHER' } as const;

/** Registers people who have no hospital record yet. */
@Injectable()
export class HospitalRecordService {
  private readonly mainBranchId = requireEnv('MAIN_BRANCH_ID');

  constructor(
    private readonly hisPatients: HisPatientPort,
    private readonly scheduling: SchedulingPort,
  ) {}

  /** Registers the person at the main branch if no branch is given. */
  async create({
    branchId = this.mainBranchId,
    ...person
  }: Omit<NewHisPatient, 'branchId'> & { branchId?: string }): Promise<HisPatient> {
    await this.checkBranch(branchId);
    return this.hisPatients.createPatient({ ...person, branchId });
  }

  async checkBranch(branchId: string): Promise<void> {
    const branches = await this.scheduling.listBranches();
    if (branches.some((branch) => branch.branchId === branchId)) return;
    throw apiError(HttpStatus.BAD_REQUEST, 'BRANCH_NOT_FOUND', 'Choose a branch from the list.');
  }
}

/** Linking the wrong record would show someone else's data, so the hospital has to decide. */
export const needsReview = () =>
  apiError(
    HttpStatus.CONFLICT,
    'RECORD_NEEDS_REVIEW',
    'We could not find one matching hospital record. Contact the hospital to continue.',
  );
