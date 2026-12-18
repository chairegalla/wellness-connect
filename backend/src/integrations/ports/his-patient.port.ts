import type { IsoDate } from './common.js';

export type Sex = 'female' | 'male' | 'other';

/** A patient record in the hospital information system (HIS). */
export interface HisPatient {
  /** The hospital's patient ID (MRN), the same at every branch. */
  patientId: string;
  fullName: string;
  dateOfBirth: IsoDate;
  sex: Sex;
  /** Mobile number in E.164 form, for example `+919876543210`. */
  mobile: string;
  registeredBranchId: string;
}

export interface NewHisPatient {
  fullName: string;
  dateOfBirth: IsoDate;
  sex: Sex;
  mobile: string;
  branchId: string;
}

/** Patient identity in the HIS: linking an app account to existing records and registering new patients. */
export abstract class HisPatientPort {
  /** HIS records that match both the mobile number and date of birth. */
  abstract findByMobileAndDateOfBirth(mobile: string, dateOfBirth: IsoDate): Promise<HisPatient[]>;

  abstract getPatient(patientId: string): Promise<HisPatient | null>;

  abstract createPatient(input: NewHisPatient): Promise<HisPatient>;
}
