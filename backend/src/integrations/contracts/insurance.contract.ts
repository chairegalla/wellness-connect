import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { InsurancePort, PolicyDetails } from '../ports/insurance.port.js';
import { expectPortError, type Setup } from './helpers.js';

const PDF = new TextEncoder().encode('%PDF-1.4');

export interface InsuranceContractSetup {
  adapter: InsurancePort;
  patientId: string;
  /** A policy that verifies with coverage. */
  validPolicy: PolicyDetails;
  /** A policy that the insurer rejects. */
  rejectedPolicy: PolicyDetails;
  /** One of the patient's claims, with a question of the insurer. */
  claimId: string;
  /** One that the insurer has decided on. */
  closedClaimId: string;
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
      const { availablePaise = 0, sumInsuredPaise, updatedAt } = result.coverage!;
      expect(availablePaise).toBeLessThanOrEqual(sumInsuredPaise);
      expect(Date.parse(updatedAt)).toBeLessThanOrEqual(Date.now());
    });

    it('takes a policy with its card, also again after a correction', async () => {
      const card = { fileName: 'card.pdf', contentType: 'application/pdf', data: PDF };
      const submission = { ...ctx.validPolicy, cardFront: card, cardBack: card };

      await expect(ctx.adapter.submitPolicy(submission)).resolves.toBeUndefined();
      await expect(
        ctx.adapter.submitPolicy({ ...submission, holderName: 'V. Rao' }),
      ).resolves.toBeUndefined();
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

    it('lists the claims that changed, and whether a question is open', async () => {
      const claim = await ctx.adapter.getClaim(ctx.claimId);
      const since = (time: number) => ctx.adapter.listClaimChanges(new Date(time).toISOString());

      const changes = await since(Date.parse(claim!.updatedAt));
      expect(changes.find(({ claimId }) => claimId === ctx.claimId)).toEqual({
        claimId: ctx.claimId,
        patientId: ctx.patientId,
        queryRaisedAt: claim!.query!.raisedAt,
      });
      const later = await since(Date.parse(claim!.updatedAt) + 1_000);
      expect(later.map(({ claimId }) => claimId)).not.toContain(ctx.claimId);
    });

    it('attaches a document to an open claim, once', async () => {
      const upload = {
        uploadId: randomUUID(),
        documentType: 'Discharge summary',
        file: { fileName: 'summary.pdf', contentType: 'application/pdf', data: PDF },
      };

      const result = await ctx.adapter.uploadClaimDocument({ ...upload, claimId: ctx.claimId });
      const again = await ctx.adapter.uploadClaimDocument({ ...upload, claimId: ctx.claimId });

      expect(again).toEqual(result);
      const { documents } = (await ctx.adapter.getClaim(ctx.claimId))!;
      expect(documents.filter(({ documentId }) => documentId === result.documentId)).toMatchObject([
        { documentType: 'Discharge summary' },
      ]);
      const other = { ...upload, uploadId: randomUUID() };
      await expectPortError(
        ctx.adapter.uploadClaimDocument({ ...other, claimId: 'CLM-DOES-NOT-EXIST' }),
        'NOT_FOUND',
      );
      await expectPortError(
        ctx.adapter.uploadClaimDocument({ ...other, claimId: ctx.closedClaimId }),
        'CONFLICT',
      );
    });
  });
}
