import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError, type IsoDateTime } from '../ports/common.js';
import {
  InsurancePort,
  isOpenClaim,
  type Claim,
  type ClaimChange,
  type ClaimDocumentUpload,
  type Insurer,
  type PolicyDetails,
  type PolicySubmission,
  type PolicyVerification,
} from '../ports/insurance.port.js';
import { INSURERS, buildClaims, buildPolicyVerifications, mapById } from './fixtures/index.js';

@Injectable()
export class MockInsuranceAdapter implements InsurancePort {
  protected readonly insurers: Map<string, Insurer> = mapById(INSURERS, 'insurerId');
  /** Verification results by `${insurerId}:${policyNumber}`. Unknown policies stay pending. */
  protected readonly policies: Map<string, PolicyVerification>;
  protected readonly claims: Map<string, Claim>;
  /** What the insurance desk was given, by reference. Not part of the port. */
  readonly submissions = new Map<string, PolicySubmission>();
  /** The claim documents the desk was told about, with their IDs, by upload ID. Not part of the port. */
  readonly uploads = new Map<string, ClaimDocumentUpload & { documentId: string }>();

  constructor() {
    const now = new Date();
    this.policies = buildPolicyVerifications(now);
    this.claims = mapById(buildClaims(now), 'claimId');
  }

  async listInsurers(): Promise<Insurer[]> {
    return [...this.insurers.values()];
  }

  async submitPolicy(submission: PolicySubmission): Promise<void> {
    this.submissions.set(submission.reference, submission);
  }

  async verifyPolicy(policy: PolicyDetails): Promise<PolicyVerification> {
    return this.policies.get(`${policy.insurerId}:${policy.policyNumber}`) ?? { status: 'pending' };
  }

  async listClaims(patientId: string): Promise<Claim[]> {
    return [...this.claims.values()].filter((claim) => claim.patientId === patientId);
  }

  async getClaim(claimId: string): Promise<Claim | null> {
    return this.claims.get(claimId) ?? null;
  }

  async listClaimChanges(since: IsoDateTime): Promise<ClaimChange[]> {
    return [...this.claims.values()]
      .filter(({ updatedAt }) => Date.parse(updatedAt) >= Date.parse(since))
      .map(({ claimId, patientId, query }) => ({
        claimId,
        patientId,
        queryRaisedAt: query?.raisedAt,
      }));
  }

  async uploadClaimDocument(upload: ClaimDocumentUpload): Promise<{ documentId: string }> {
    const { uploadId, claimId, documentType } = upload;
    const claim = this.claims.get(claimId);
    if (!claim) throw new PortError('NOT_FOUND', `Claim ${claimId} not found`);
    const known = this.uploads.get(uploadId);
    if (known) return { documentId: known.documentId };
    if (!isOpenClaim(claim)) throw new PortError('CONFLICT', `Claim ${claimId} is closed`);
    const documentId = randomUUID();
    const uploadedAt = new Date().toISOString();
    this.uploads.set(uploadId, { ...upload, documentId });
    this.claims.set(claimId, {
      ...claim,
      documents: [...claim.documents, { documentId, documentType, uploadedAt }],
      updatedAt: uploadedAt,
    });
    return { documentId };
  }
}
