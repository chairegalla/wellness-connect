import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { indianDate } from '../config/india-time.js';
import { PortError } from '../integrations/ports/common.js';
import {
  InsurancePort,
  isOpenClaim,
  type Claim,
  type ClaimDocument,
  type ClaimQuery,
  type Insurer,
} from '../integrations/ports/insurance.port.js';
import { newestFirst, RecordAccessService, type Viewer } from '../records/record-access.service.js';
import type { Upload } from '../uploads/upload.js';
import { InsuranceDirectoryService, type BranchName } from './insurance-directory.service.js';
import { policyNumberEnding } from './policy-number-cipher.js';

type CopiedFields =
  'claimId' | 'kind' | 'type' | 'status' | 'claimedPaise' | 'submittedAt' | 'updatedAt';

export interface ClaimSummary extends Pick<Claim, CopiedFields> {
  /** Null when the insurer is no longer listed. */
  insurer: Pick<Insurer, 'insurerId' | 'name'> | null;
  policyNumberEnding: string;
  /** Null when the branch is no longer listed. */
  branch: BranchName | null;
  approvedPaise: number | null;
  canUpload: boolean;
}

export interface ClaimDetails extends ClaimSummary {
  query: ClaimQuery | null;
  documents: ClaimDocument[];
}

export interface NewClaimDocument {
  id: string;
  documentType: string;
}

/** Claims and cashless pre-authorizations, read from the insurance desk each time. */
@Injectable()
export class ClaimsService {
  constructor(
    private readonly insurance: InsurancePort,
    private readonly access: RecordAccessService,
    private readonly audit: AuditService,
    private readonly directory: InsuranceDirectoryService,
  ) {}

  async list(viewer: Viewer): Promise<ClaimSummary[]> {
    const claims = await this.insurance.listClaims(await this.access.patientId(viewer));
    const summaries = await this.summarize(claims);
    await this.access.log(viewer, 'claim.listed');
    return summaries.sort(newestFirst(({ updatedAt }) => updatedAt));
  }

  async get(viewer: Viewer, claimId: string): Promise<ClaimDetails> {
    const claim = await this.access.requireOwn(viewer, this.insurance.getClaim(claimId));
    const details = await this.describe(claim);
    await this.access.log(viewer, 'claim.viewed', claimId);
    return details;
  }

  /** The phone chooses the ID, so an upload whose answer was lost can be sent again. */
  async upload(
    viewer: Viewer,
    claimId: string,
    { id: uploadId, documentType }: NewClaimDocument,
    { contentType, extension, data }: Upload,
  ): Promise<ClaimDetails> {
    const claim = await this.access.requireOwn(viewer, this.insurance.getClaim(claimId));
    const fileName = `claim-document-${indianDate(Date.now())}.${extension}`;
    const file = { fileName, contentType, data };
    const { documentId } = await this.insurance
      .uploadClaimDocument({ uploadId, claimId, documentType, file })
      .catch((error: unknown) => {
        if (error instanceof PortError && error.code === 'CONFLICT') throw closed();
        throw error;
      });
    await this.audit.record({
      actor: { type: 'ACCOUNT', id: viewer.accountId },
      action: 'claim_document.uploaded',
      profileId: viewer.profileId,
      entity: { type: 'claim', id: claimId },
      metadata: { documentId },
      ...viewer.info,
    });
    return this.describe((await this.insurance.getClaim(claimId)) ?? claim);
  }

  private async describe(claim: Claim): Promise<ClaimDetails> {
    const [summary] = await this.summarize([claim]);
    const { query, documents } = claim;
    return {
      ...summary!,
      query: query
        ? {
            message: query.message,
            requestedDocuments: query.requestedDocuments,
            raisedAt: query.raisedAt,
          }
        : null,
      documents: documents.map(({ documentId, documentType, uploadedAt }) => ({
        documentId,
        documentType,
        uploadedAt,
      })),
    };
  }

  private async summarize(claims: Claim[]): Promise<ClaimSummary[]> {
    if (claims.length === 0) return [];
    const names = await this.directory.names();
    return claims.map((claim) => {
      const insurer = names.insurer(claim.insurerId);
      return {
        claimId: claim.claimId,
        kind: claim.kind,
        type: claim.type,
        status: claim.status,
        insurer: insurer && { insurerId: insurer.insurerId, name: insurer.name },
        policyNumberEnding: policyNumberEnding(claim.policyNumber),
        branch: names.branch(claim.branchId),
        claimedPaise: claim.claimedPaise,
        approvedPaise: claim.approvedPaise ?? null,
        canUpload: isOpenClaim(claim),
        submittedAt: claim.submittedAt,
        updatedAt: claim.updatedAt,
      };
    });
  }
}

function closed() {
  return apiError(
    HttpStatus.CONFLICT,
    'CLAIM_CLOSED',
    'The insurer has decided on this claim, so documents can no longer be added.',
  );
}
