import { randomUUID } from 'node:crypto';
import { BadRequestException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { indianDate } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { IsoDate } from '../integrations/ports/common.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import type { Coverage, Insurer } from '../integrations/ports/insurance.port.js';
import { RecordAccessService, type Viewer } from '../records/record-access.service.js';
import type { Upload } from '../uploads/upload.js';
import { InsuranceDirectoryService, type BranchName } from './insurance-directory.service.js';
import { policyNumberEnding, PolicyNumberCipher } from './policy-number-cipher.js';
import {
  isoDay,
  PolicyStatusService,
  type PolicyState,
  type PolicyWithPatient,
} from './policy-status.service.js';

/** What the patient fills in. Dates are ISO dates. */
export interface PolicyFields {
  insurerId: string;
  policyNumber: string;
  holderName: string;
  validFrom: IsoDate;
  validTo: IsoDate;
}

/** The two sides of the insurance card. */
export interface Card {
  front: Upload;
  back: Upload;
}

/** Where they are in the file storage. */
interface CardKeys {
  cardFrontKey: string;
  cardBackKey: string;
}

export interface PolicyView extends Omit<PolicyState, 'coverage'> {
  id: string;
  /** Null when the insurer is no longer listed. */
  insurer: Pick<Insurer, 'insurerId' | 'name'> | null;
  policyNumberEnding: string;
  holderName: string;
  /** False when the insurer is not empanelled with the hospital group. */
  cashlessAvailable: boolean;
  cashlessBranches: BranchName[];
  coverage: {
    sumInsuredPaise: number;
    availablePaise: number | null;
    coPayPercent: number | null;
    roomRentLimitPaise: number | null;
    updatedAt: string;
  } | null;
}

const WITH_PATIENT = { profile: { select: { hisPatientId: true } } } as const;

/** The insurance policies of a person. Every account linked to the person sees the same list. */
@Injectable()
export class PoliciesService {
  private readonly logger = new Logger(PoliciesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: RecordAccessService,
    private readonly storage: FileStorage,
    private readonly directory: InsuranceDirectoryService,
    private readonly cipher: PolicyNumberCipher,
    private readonly states: PolicyStatusService,
  ) {}

  async list(viewer: Viewer): Promise<PolicyView[]> {
    const policies = await this.prisma.insurancePolicy.findMany({
      where: { profileId: viewer.profileId },
      include: WITH_PATIENT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const views = await this.views(policies);
    await this.access.log(viewer, 'policy.listed');
    return views;
  }

  async get(viewer: Viewer, id: string): Promise<PolicyView> {
    const policy = await this.find(viewer, id);
    if (!policy) throw notFound();
    const [view] = await this.views([policy]);
    await this.access.log(viewer, 'policy.viewed', id);
    return view!;
  }

  /** The phone chooses the ID, so a request whose answer was lost can be sent again. */
  async add(
    viewer: Viewer,
    { id, ...fields }: PolicyFields & { id: string },
    card: Card,
  ): Promise<PolicyView> {
    // A repeat does not need its files saved again.
    if ((await this.prisma.insurancePolicy.count({ where: { id } })) === 0) {
      await this.create(viewer, id, fields, card);
    }
    const saved = await this.find(viewer, id);
    if (!saved) {
      throw apiError(HttpStatus.CONFLICT, 'POLICY_ID_USED', 'Choose a new ID and try again.');
    }
    const [view] = await this.views([saved]);
    return view!;
  }

  /** What is left out stays as it is. The insurance desk then verifies the policy again. */
  async update(
    viewer: Viewer,
    id: string,
    changes: Partial<PolicyFields>,
    card: Partial<Card>,
  ): Promise<PolicyView> {
    if (!(await this.find(viewer, id))) throw notFound();
    if (changes.insurerId !== undefined) await this.directory.requireInsurer(changes.insurerId);
    const keys = await this.saveCard(card);
    const before = await this.orDiscard(keys, () =>
      this.prisma.$transaction(async (tx) => {
        // Two phones may change it at the same moment, and no old card may be left behind.
        await tx.$queryRaw`SELECT "id" FROM "insurance_policies" WHERE "id" = ${id}::uuid FOR UPDATE`;
        const current = await tx.insurancePolicy.findUnique({ where: { id } });
        if (!current) throw notFound();
        checkDates({
          validFrom: changes.validFrom ?? isoDay(current.validFrom),
          validTo: changes.validTo ?? isoDay(current.validTo),
        });
        await tx.insurancePolicy.update({
          where: { id },
          data: {
            ...this.toColumns(id, changes),
            ...keys,
            submittedAt: null,
            expiryNoticeAt: null,
          },
        });
        await this.record(viewer, 'policy.updated', id, tx);
        return current;
      }),
    );
    if (keys.cardFrontKey) await this.discard([before.cardFrontKey]);
    if (keys.cardBackKey) await this.discard([before.cardBackKey]);
    const saved = await this.find(viewer, id);
    if (!saved) throw notFound();
    const [view] = await this.views([saved]);
    return view!;
  }

  private async create(
    viewer: Viewer,
    id: string,
    fields: PolicyFields,
    card: Card,
  ): Promise<void> {
    checkDates(fields);
    await this.directory.requireInsurer(fields.insurerId);
    const keys = (await this.saveCard(card)) as CardKeys;
    const count = await this.orDiscard(keys, () =>
      this.prisma.$transaction(async (tx) => {
        const created = await tx.insurancePolicy.createMany({
          data: [{ ...this.toColumns(id, fields), ...keys, id, profileId: viewer.profileId }],
          skipDuplicates: true,
        });
        if (created.count > 0) await this.record(viewer, 'policy.added', id, tx);
        return created.count;
      }),
    );
    // Another try was faster.
    if (count === 0) await this.discard(Object.values(keys));
  }

  private find({ profileId }: Viewer, id: string): Promise<PolicyWithPatient | null> {
    return this.prisma.insurancePolicy.findFirst({
      where: { id, profileId },
      include: WITH_PATIENT,
    });
  }

  private async views(policies: PolicyWithPatient[]): Promise<PolicyView[]> {
    if (policies.length === 0) return [];
    const [names, states] = await Promise.all([
      this.directory.names(),
      Promise.all(policies.map((policy) => this.states.stateOf(policy))),
    ]);
    return policies.map(({ id, insurerId, policyNumberEnding, holderName }, index) => {
      const { coverage, ...state } = states[index]!;
      const insurer = names.insurer(insurerId);
      const cashlessBranchIds = insurer?.cashlessBranchIds ?? [];
      return {
        id,
        insurer: insurer && { insurerId, name: insurer.name },
        policyNumberEnding,
        holderName,
        ...state,
        cashlessAvailable: cashlessBranchIds.length > 0,
        cashlessBranches: cashlessBranchIds.flatMap((branchId) => names.branch(branchId) ?? []),
        coverage: coverage && coverageView(coverage),
      };
    });
  }

  /** Works for a new policy and for a change, where fields can be missing. */
  private toColumns<T extends Partial<PolicyFields>>(
    id: string,
    { policyNumber, validFrom, validTo, ...rest }: T,
  ) {
    return {
      ...rest,
      ...(policyNumber !== undefined && {
        policyNumberEncrypted: this.cipher.encrypt(policyNumber, id),
        policyNumberEnding: policyNumberEnding(policyNumber),
      }),
      ...(validFrom !== undefined && { validFrom: new Date(validFrom) }),
      ...(validTo !== undefined && { validTo: new Date(validTo) }),
    } as Omit<T, 'policyNumber' | 'validFrom' | 'validTo'> & {
      policyNumberEncrypted: string;
      policyNumberEnding: string;
      validFrom: Date;
      validTo: Date;
    };
  }

  /** Each file gets a new key, so nothing is replaced before the change itself is saved. */
  private async saveCard({ front, back }: Partial<Card>): Promise<Partial<CardKeys>> {
    const save = async (side: string, { extension, contentType, data }: Upload) => {
      const key = `insurance-cards/${randomUUID()}`;
      await this.storage.save(key, { fileName: `card-${side}.${extension}`, contentType, data });
      return key;
    };
    const keys: Partial<CardKeys> = {};
    return this.orDiscard(keys, async () => {
      if (front) keys.cardFrontKey = await save('front', front);
      if (back) keys.cardBackKey = await save('back', back);
      return keys;
    });
  }

  /** Deletes the new files again when the change they belong to cannot be saved. */
  private async orDiscard<T>(keys: Partial<CardKeys>, save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (error) {
      await this.discard(Object.values(keys));
      throw error;
    }
  }

  /** The request itself is decided by now, so a failure is only logged. */
  private async discard(keys: string[]): Promise<void> {
    for (const key of keys) {
      await this.storage.delete(key).catch((error: unknown) => {
        this.logger.error({ err: error, fileKey: key }, 'An insurance card was not deleted');
      });
    }
  }

  /** The ID only: the details are personal data. */
  private async record(
    { accountId, profileId, info }: Viewer,
    action: `policy.${string}`,
    id: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.audit.record(
      {
        actor: { type: 'ACCOUNT', id: accountId },
        action,
        profileId,
        entity: { type: 'policy', id },
        ...info,
      },
      tx,
    );
  }
}

function coverageView(coverage: Coverage): PolicyView['coverage'] {
  const { sumInsuredPaise, availablePaise, coPayPercent, roomRentLimitPaise, updatedAt } = coverage;
  return {
    sumInsuredPaise,
    availablePaise: availablePaise ?? null,
    coPayPercent: coPayPercent ?? null,
    roomRentLimitPaise: roomRentLimitPaise ?? null,
    updatedAt,
  };
}

/** A policy that is over cannot be added, and an expired one cannot be saved without new dates. */
function checkDates({ validFrom, validTo }: Pick<PolicyFields, 'validFrom' | 'validTo'>): void {
  if (validTo >= validFrom && validTo >= indianDate(Date.now())) return;
  throw new BadRequestException({
    code: 'INVALID_REQUEST',
    message: 'Some fields are missing or not valid.',
    fields: ['validTo'],
  });
}

function notFound() {
  return apiError(HttpStatus.NOT_FOUND, 'POLICY_NOT_FOUND', 'This policy was not found.');
}
