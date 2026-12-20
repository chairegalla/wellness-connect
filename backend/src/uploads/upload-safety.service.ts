import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import { MalwareScanner } from '../integrations/ports/malware-scanner.port.js';
import type { Viewer } from '../records/record-access.service.js';
import { cleanPhoto } from './clean-photo.js';
import { fileTypeOf, type FileType } from './file-type.js';

/** A file that was checked. Its original name is dropped: it can say something private. */
export interface Upload extends FileType {
  data: Uint8Array;
}

/** Checks every uploaded file before any other code sees it. */
@Injectable()
export class UploadSafetyService {
  private readonly logger = new Logger(UploadSafetyService.name);

  constructor(
    private readonly scanner: MalwareScanner,
    private readonly storage: FileStorage,
    private readonly audit: AuditService,
  ) {}

  /** Returns the file as it may be kept, or throws. `field` is where it was in the form. */
  async check(field: string, data: Uint8Array, viewer: Viewer): Promise<Upload> {
    const type = fileTypeOf(data);
    if (!type) throw wrongType(field);
    // Before the picture is opened, which is when a harmful one would do its harm.
    const result = await this.scanner.scan(data);
    if (!result.isClean) {
      await this.quarantine(type, data, result.threat, viewer);
      throw notSafe(field);
    }
    if (!type.contentType.startsWith('image/')) return { ...type, data };
    const cleaned = await cleanPhoto(data, type.contentType).catch((error: unknown) => {
      this.logger.warn({ err: error, ...type }, 'An uploaded photo could not be read');
      throw wrongType(field);
    });
    return { ...type, data: cleaned };
  }

  /** Kept apart for the security team. No code reads it, so nobody can open it by accident. */
  private async quarantine(
    { contentType }: FileType,
    data: Uint8Array,
    threat: string,
    { accountId, profileId, info }: Viewer,
  ): Promise<void> {
    const id = randomUUID();
    this.logger.warn({ accountId, threat }, 'Security: malware was found in an upload');
    // It is refused in any case, so a failure here must not hide that.
    const file = { fileName: 'quarantined', contentType: 'application/octet-stream', data };
    await this.storage.save(`quarantine/${id}`, file).catch((error: unknown) => {
      this.logger.error({ err: error }, 'A harmful upload was not kept for checking');
    });
    await this.audit.record({
      actor: { type: 'ACCOUNT', id: accountId },
      action: 'upload.malware_found',
      outcome: 'DENIED',
      profileId,
      entity: { type: 'quarantined_file', id },
      metadata: { threat, contentType },
      ...info,
    });
  }
}

const wrongType = (field: string) =>
  apiError(
    HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    'FILE_TYPE_NOT_ALLOWED',
    'Choose a JPEG, PNG or PDF file.',
    { fields: [field] },
  );

const notSafe = (field: string) =>
  apiError(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'FILE_NOT_SAFE',
    'This file did not pass the safety check. Choose a different one.',
    { fields: [field] },
  );
