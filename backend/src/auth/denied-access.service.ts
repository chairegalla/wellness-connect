import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestInfo } from './request-info.js';

const MAX_IDS = 5;
const MAX_ID_LENGTH = 100;

/**
 * Writes down that an account asked for something that is not theirs, or does not exist: the answer
 * does not tell the two apart, and neither does this. Many of them point to someone trying out IDs.
 */
@Injectable()
export class DeniedAccessService {
  private readonly logger = new Logger(DeniedAccessService.name);

  constructor(private readonly audit: AuditService) {}

  /** `kind` is what was asked for, such as `policy`, and `ids` are as the caller sent them. */
  async record(accountId: string, kind: string, ids: string[], info: RequestInfo): Promise<void> {
    this.logger.warn({ accountId, kind }, 'Security: access to a record was denied');
    const id = ids
      .slice(0, MAX_IDS)
      .map((item) => item.slice(0, MAX_ID_LENGTH))
      .join(' ');
    await this.audit.record({
      actor: { type: 'ACCOUNT', id: accountId },
      action: 'record.access_denied',
      outcome: 'DENIED',
      entity: id ? { type: kind, id } : undefined,
      ...info,
    });
  }
}
