import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { AuditLog } from '../generated/prisma/client.js';
import { AuditArchive } from '../integrations/ports/audit-archive.port.js';

/**
 * Rows get their number before they are saved, so a row can appear after a later one. By this time
 * every row that had begun is there: our transactions take seconds.
 */
const SETTLE_MS = 5 * 60_000;
export const ROWS_PER_FILE = 1_000;
const FILES_PER_RUN = 20;

/** Copies the audit log to write-once storage. `audit_archive_batches` says how far it got. */
@Injectable()
export class AuditArchiveService {
  private readonly logger = new Logger(AuditArchiveService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly archive: AuditArchive,
  ) {}

  /** Copies what is new. Safe to repeat: after a failure it goes on with the same rows. */
  async copyNew(): Promise<void> {
    for (let file = 0; file < FILES_PER_RUN; file += 1) {
      if ((await this.copyFile()) < ROWS_PER_FILE) return;
    }
    this.logger.warn('The audit archive is behind, and goes on in the next run');
  }

  private async copyFile(): Promise<number> {
    const { _max } = await this.prisma.auditArchiveBatch.aggregate({ _max: { lastId: true } });
    const rows = await this.prisma.auditLog.findMany({
      where: { id: { gt: _max.lastId ?? 0n } },
      orderBy: { id: 'asc' },
      take: ROWS_PER_FILE,
    });
    const settledBefore = Date.now() - SETTLE_MS;
    const firstNew = rows.findIndex(({ occurredAt }) => occurredAt.getTime() > settledBefore);
    const settled = firstNew < 0 ? rows : rows.slice(0, firstNew);
    const [first, last] = [settled[0], settled.at(-1)];
    if (!first || !last) return 0;

    const day = first.occurredAt.toISOString().slice(0, 10).replaceAll('-', '/');
    const fileKey = `audit/${day}/${first.id}-${last.id}.jsonl`;
    await this.archive.add(fileKey, settled.map(toLine).join(''));
    // Last, so that rows are copied twice rather than not at all. Another run may have been faster.
    await this.prisma.auditArchiveBatch.createMany({
      data: [{ firstId: first.id, lastId: last.id, fileKey }],
      skipDuplicates: true,
    });
    return settled.length;
  }
}

const toLine = (row: AuditLog) => `${JSON.stringify({ ...row, id: String(row.id) })}\n`;
