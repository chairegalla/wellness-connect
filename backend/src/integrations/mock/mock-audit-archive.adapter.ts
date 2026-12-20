import { Injectable } from '@nestjs/common';
import { AuditArchive } from '../ports/audit-archive.port.js';

/** Keeps the files in memory until the backend stops, so they are not protected at all. */
@Injectable()
export class MockAuditArchiveAdapter implements AuditArchive {
  readonly files = new Map<string, string>();

  async add(key: string, data: string): Promise<void> {
    if (!this.files.has(key)) this.files.set(key, data);
  }
}
