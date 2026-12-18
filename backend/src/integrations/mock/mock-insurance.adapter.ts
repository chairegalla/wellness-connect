import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError } from '../ports/common.js';
import {
  InsurancePort,
  type Claim,
  type ClaimDocumentUpload,
  type Insurer,
  type PolicyDetails,
  type PolicyVerification,
} from '../ports/insurance.port.js';
import { INSURERS, buildClaims, buildPolicyVerifications, mapById } from './fixtures/index.js';

@Injectable()
export class MockInsuranceAdapter implements InsurancePort {
  protected readonly insurers: Map<string, Insurer> = mapById(INSURERS, 'insurerId');
  /** Verification results by `${insurerId}:${policyNumber}`. Unknown policies stay pending. */
  protected readonly policies: Map<string, PolicyVerification>;
  protected readonly claims: Map<string, Claim>;

  constructor() {
    const now = new Date();
    this.policies = buildPolicyVerifications(now);
    this.claims = mapById(buildClaims(now), 'claimId');
  }

  async listInsurers(): Promise<Insurer[]> {
    return [...this.insurers.values()];
  }

  async verifyPolicy(policy: PolicyDetails): Promise<PolicyVerification> {
    if (!this.insurers.has(policy.insurerId)) {
      return { status: 'rejected', reason: 'Insurer is not on the hospital panel' };
    }
    return this.policies.get(`${policy.insurerId}:${policy.policyNumber}`) ?? { status: 'pending' };
  }

  async listClaims(patientId: string): Promise<Claim[]> {
    return [...this.claims.values()].filter((claim) => claim.patientId === patientId);
  }

  async getClaim(claimId: string): Promise<Claim | null> {
    return this.claims.get(claimId) ?? null;
  }

  async uploadClaimDocument(upload: ClaimDocumentUpload): Promise<{ documentId: string }> {
    if (!this.claims.has(upload.claimId)) {
      throw new PortError('NOT_FOUND', `Claim ${upload.claimId} not found`);
    }
    return { documentId: randomUUID() };
  }
}
