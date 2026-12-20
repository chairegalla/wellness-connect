import {
  createParamDecorator,
  HttpStatus,
  Injectable,
  type ExecutionContext,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import type { RequestInfo } from '../auth/request-info.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { PortError, type DocumentFile } from '../integrations/ports/common.js';
import { BulkAccessService } from './bulk-access.service.js';
import { SchedulingPort, type Branch, type Doctor } from '../integrations/ports/scheduling.port.js';

/** Who looks at the records of which person, for the audit log. */
export interface Viewer {
  accountId: string;
  profileId: string;
  /** The PIN or the fingerprint was checked in the last 5 minutes. */
  isSteppedUp: boolean;
  info: RequestInfo;
}

/** The `Viewer` behind a request for a route that is `@ProfileScoped()`. */
export function viewerOf(context: ExecutionContext): Viewer {
  const {
    signedIn,
    isSteppedUp = false,
    profileId,
    id,
    ip,
  } = context
    .switchToHttp()
    .getRequest<AuthenticatedRequest & { profileId?: string; id?: unknown }>();
  if (!signedIn || !profileId) throw new Error('CurrentViewer needs ProfileScoped');
  const requestId = typeof id === 'string' ? id : undefined;
  const info = { requestId, ipAddress: ip };
  return { accountId: signedIn.accountId, profileId, isSteppedUp, info };
}

/** Passes a `Viewer` to a method of a controller that is `@ProfileScoped()`. */
export const CurrentViewer = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  viewerOf(context),
);

export interface RecordOrigin {
  /** Null when the doctor is no longer at the hospital. */
  doctor: Pick<Doctor, 'doctorId' | 'name' | 'specialty'> | null;
  /** Null when the branch is no longer listed. */
  branch: Pick<Branch, 'branchId' | 'name' | 'city'> | null;
}

type RecordKind =
  | 'report'
  | 'prescription'
  | 'visit'
  | 'discharge_summary'
  | 'claim_pack'
  | 'policy'
  | 'claim'
  | 'pharmacy_order';
type RecordAction = `${RecordKind}.${'listed' | 'viewed' | 'downloaded'}`;

/** What reports, prescriptions, visits, insurance claims and orders have in common. */
@Injectable()
export class RecordAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scheduling: SchedulingPort,
    private readonly bulkAccess: BulkAccessService,
  ) {}

  async patientId({ profileId }: Viewer): Promise<string> {
    const profile = await this.prisma.profile.findUniqueOrThrow({ where: { id: profileId } });
    return profile.hisPatientId;
  }

  /** The record, if it is this person's. Otherwise the same error as if it did not exist. */
  async requireOwn<T extends { patientId: string }>(
    viewer: Viewer,
    record: Promise<T | null>,
  ): Promise<T> {
    const [patientId, found] = await Promise.all([this.patientId(viewer), record]);
    if (found?.patientId !== patientId) {
      throw apiError(HttpStatus.NOT_FOUND, 'RECORD_NOT_FOUND', 'This record was not found.');
    }
    return found;
  }

  /** Call it before anything is shown: without an entry in the audit log, nobody sees a record. */
  async log(viewer: Viewer, action: RecordAction, recordId?: string): Promise<void> {
    await this.audit.record({
      actor: { type: 'ACCOUNT', id: viewer.accountId },
      action,
      profileId: viewer.profileId,
      entity: recordId ? { type: action.split('.')[0]!, id: recordId } : undefined,
      ...viewer.info,
    });
    if (recordId) {
      await this.bulkAccess.count(viewer.accountId, action.split('.')[0]!, recordId);
    }
  }

  /** Reads a PDF from the hospital system. The file is named here: a test's name is private. */
  async document(load: Promise<DocumentFile>, fileName: string): Promise<DocumentFile> {
    const { data } = await load.catch((error: unknown) => {
      if (error instanceof PortError && error.code === 'NOT_FOUND') throw documentNotReady();
      throw error;
    });
    if (Buffer.from(data.subarray(0, 5)).toString('latin1') !== '%PDF-') {
      throw new PortError('UNAVAILABLE', 'The document is not a PDF');
    }
    return { fileName, contentType: 'application/pdf', data };
  }

  /** Looks up the doctors and branches of all the records at once. */
  async origins(
    records: { doctorId: string; branchId: string }[],
  ): Promise<(record: { doctorId: string; branchId: string }) => RecordOrigin> {
    const doctorIds = [...new Set(records.map(({ doctorId }) => doctorId))];
    const [branches, doctors] = await Promise.all([
      records.length > 0 ? this.scheduling.listBranches() : [],
      Promise.all(doctorIds.map((id) => this.scheduling.getDoctor(id))),
    ]);
    return ({ doctorId, branchId }) => {
      const doctor = doctors.find((item) => item?.doctorId === doctorId);
      const branch = branches.find((item) => item.branchId === branchId);
      return {
        doctor: doctor ? { doctorId, name: doctor.name, specialty: doctor.specialty } : null,
        branch: branch ? { branchId, name: branch.name, city: branch.city } : null,
      };
    };
  }
}

export function documentNotReady() {
  return apiError(HttpStatus.CONFLICT, 'DOCUMENT_NOT_READY', 'This document is not ready yet.');
}

/** Sorts records so that the newest comes first. */
export function newestFirst<T>(timeOf: (record: T) => string): (a: T, b: T) => number {
  return (a, b) => Date.parse(timeOf(b)) - Date.parse(timeOf(a));
}
