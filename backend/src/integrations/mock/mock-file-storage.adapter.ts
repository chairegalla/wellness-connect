import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError, type DocumentFile } from '../ports/common.js';
import { FileStorage } from '../ports/file-storage.port.js';

/** Keeps files in memory until the backend stops. `MockFilesController` answers its links. */
@Injectable()
export class MockFileStorageAdapter implements FileStorage {
  protected readonly files = new Map<string, DocumentFile>();
  protected readonly links = new Map<string, { key: string; expiresAt: number }>();

  async save(key: string, file: DocumentFile): Promise<void> {
    this.files.set(key, file);
  }

  async read(key: string): Promise<DocumentFile> {
    const file = this.files.get(key);
    if (!file) throw new PortError('NOT_FOUND', 'File not found');
    return file;
  }

  /** Relative to the API's own address, which differs between an emulator, a phone and a test. */
  async createLink(key: string, expiresInSeconds: number): Promise<string> {
    if (!this.files.has(key)) throw new PortError('NOT_FOUND', 'File not found');
    const token = randomBytes(32).toString('base64url');
    this.links.set(token, { key, expiresAt: Date.now() + expiresInSeconds * 1000 });
    return `/v1/mock-files/${token}`;
  }

  async delete(key: string): Promise<void> {
    this.files.delete(key);
  }

  /** What a link leads to, or null once it has expired. Not part of the port. */
  open(token: string): DocumentFile | null {
    const link = this.links.get(token);
    if (!link || link.expiresAt <= Date.now()) return null;
    return this.files.get(link.key) ?? null;
  }
}
