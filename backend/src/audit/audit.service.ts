import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { AuditActorType, AuditOutcome, Prisma } from '../generated/prisma/client.js';
import { redact } from '../logging/redact.js';

export interface AuditEntry {
  actor: {
    type: AuditActorType;
    /** The account ID, staff ID or job name. */
    id?: string;
  };
  /** What happened, as `subject.verb`, for example `report.viewed`. */
  action: `${string}.${string}`;
  outcome?: AuditOutcome;
  /** The profile whose data was involved. */
  profileId?: string;
  entity?: { type: string; id: string };
  requestId?: string;
  ipAddress?: string;
  /** Extra facts, never health information. Sensitive fields are redacted as they are in logs. */
  metadata?: Record<string, string | number | boolean>;
}

/**
 * Writes the audit trail. It can only add entries, and the database refuses any change to them.
 * A failed write throws, so an action that must be audited does not go ahead without its entry.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Pass the transaction client to save the entry together with the change it describes. */
  async record(entry: AuditEntry, client: Prisma.TransactionClient = this.prisma): Promise<void> {
    await client.auditLog.create({
      data: {
        actorType: entry.actor.type,
        actorId: entry.actor.id,
        action: entry.action,
        outcome: entry.outcome,
        profileId: entry.profileId,
        entityType: entry.entity?.type,
        entityId: entry.entity?.id,
        requestId: entry.requestId,
        ipAddress: entry.ipAddress,
        metadata: entry.metadata && (redact(entry.metadata) as Prisma.InputJsonObject),
      },
    });
  }
}
