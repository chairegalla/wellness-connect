import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AUDIT_ARCHIVE_QUEUE, AuditArchiveProcessor } from './audit-archive.processor.js';
import { AuditArchiveService } from './audit-archive.service.js';

/** The write-once copy of the audit log. */
@Module({
  imports: [BullModule.registerQueue({ name: AUDIT_ARCHIVE_QUEUE })],
  providers: [AuditArchiveService, AuditArchiveProcessor],
})
export class AuditArchiveModule {}
