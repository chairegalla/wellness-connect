import { beforeEach, describe, expect, it } from 'vitest';
import type { HisPatientPort, NewHisPatient } from '../ports/his-patient.port.js';
import type { Setup } from './helpers.js';

export interface HisPatientContractSetup {
  adapter: HisPatientPort;
  /** A patient known to exist. */
  existing: { patientId: string; mobile: string; dateOfBirth: string };
  /** A new patient to register. */
  newPatient: NewHisPatient;
}

export function describeHisPatientContract(
  label: string,
  setup: Setup<HisPatientContractSetup>,
): void {
  describe(`HisPatientPort contract: ${label}`, () => {
    let ctx: HisPatientContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    it('finds a patient by mobile number and date of birth', async () => {
      const matches = await ctx.adapter.findByMobileAndDateOfBirth(
        ctx.existing.mobile,
        ctx.existing.dateOfBirth,
      );

      expect(matches.map((patient) => patient.patientId)).toContain(ctx.existing.patientId);
      for (const patient of matches) {
        expect(patient.mobile).toBe(ctx.existing.mobile);
        expect(patient.dateOfBirth).toBe(ctx.existing.dateOfBirth);
      }
    });

    it('finds nobody when the date of birth does not match', async () => {
      await expect(
        ctx.adapter.findByMobileAndDateOfBirth(ctx.existing.mobile, '1900-01-01'),
      ).resolves.toEqual([]);
    });

    it('returns null for an unknown patient ID', async () => {
      await expect(ctx.adapter.getPatient('MRN-DOES-NOT-EXIST')).resolves.toBeNull();
    });

    it('registers a new patient who can then be found', async () => {
      const created = await ctx.adapter.createPatient(ctx.newPatient);

      expect(created.patientId).toBeTruthy();
      expect(created).toMatchObject({
        fullName: ctx.newPatient.fullName,
        registeredBranchId: ctx.newPatient.branchId,
      });
      await expect(ctx.adapter.getPatient(created.patientId)).resolves.toEqual(created);
    });
  });
}
