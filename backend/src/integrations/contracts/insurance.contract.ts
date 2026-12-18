import { beforeEach, describe, expect, it } from 'vitest';
import type { InsurancePort, PolicyDetails } from '../ports/insurance.port.js';
import { expectPortError, type Setup } from './helpers.js';

export interface InsuranceContractSetup {
  adapter: InsurancePort;
  patientId: string;
  /** A policy that verifies with coverage. */
  validPolicy: PolicyDetails;
  /** A policy that the insurer rejects. */
  rejectedPolicy: PolicyDetails;
  /** One of the patient's claims. */
  claimId: string;
}

export function describeInsuranceContract(
  label: string,
  setup: Setup<InsuranceContractSetup>,
): void {
  describe(`InsurancePort contract: ${label}`, () => {
    let ctx: InsuranceContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    it('lists insurers with the branches where cashless is available', async () => {
      const insurers = await ctx.adapter.listInsurers();

      expect(insurers.map((insurer) => insurer.insurerId)).toContain(ctx.validPolicy.insurerId);
      expect(insurers.every((insurer) => Array.isArray(insurer.cashlessBranchIds))).toBe(true);
    });

    it('verifies a valid policy with its coverage', async () => {
      const result = await ctx.adapter.verifyPolicy(ctx.validPolicy);

      expect(result.status).toBe('verified');
      expect(result.coverage).toBeDefined();
      expect(result.coverage!.availablePaise).toBeLessThanOrEqual(result.coverage!.sumInsuredPaise);
    });

    it('rejects an invalid policy with a reason', async () => {
      const result = await ctx.adapter.verifyPolicy(ctx.rejectedPolicy);

      expect(result.status).toBe('rejected');
      expect(result.reason).toBeTruthy();
    });

    it("lists the patient's claims and returns one by ID", async () => {
      const claims = await ctx.adapter.listClaims(ctx.patientId);

      expect(claims.map((claim) => claim.claimId)).toContain(ctx.claimId);
      expect(claims.every((claim) => claim.patientId === ctx.patientId)).toBe(true);
      await expect(ctx.adapter.getClaim(ctx.claimId)).resolves.toMatchObject({
        claimId: ctx.claimId,
      });
      await expect(ctx.adapter.getClaim('CLM-DOES-NOT-EXIST')).resolves.toBeNull();
    });

    it('accepts a document for a known claim only', async () => {
      const upload = {
        documentType: 'discharge-summary',
        fileName: 'summary.pdf',
        contentType: 'application/pdf',
        data: new TextEncoder().encode('%PDF-1.4'),
      };

      const result = await ctx.adapter.uploadClaimDocument({ ...upload, claimId: ctx.claimId });
      expect(result.documentId).toBeTruthy();
      await expectPortError(
        ctx.adapter.uploadClaimDocument({ ...upload, claimId: 'CLM-DOES-NOT-EXIST' }),
        'NOT_FOUND',
      );
    });
  });
}
