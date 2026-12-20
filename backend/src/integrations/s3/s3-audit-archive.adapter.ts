import { PutObjectCommand, S3ServiceException } from '@aws-sdk/client-s3';
import { Injectable } from '@nestjs/common';
import { requireEnv } from '../../config/env.js';
import { AuditArchive } from '../ports/audit-archive.port.js';
import { callS3, createS3Client } from './s3-client.js';

const RETENTION_YEARS = 3;
const ALREADY_THERE = 412;

/** The bucket must have Object Lock. Then "compliance" mode binds the owner of the account too. */
@Injectable()
export class S3AuditArchiveAdapter implements AuditArchive {
  private readonly s3 = createS3Client();
  private readonly bucket = requireEnv('AUDIT_ARCHIVE_BUCKET');

  async add(key: string, data: string): Promise<void> {
    const keepUntil = new Date();
    keepUntil.setUTCFullYear(keepUntil.getUTCFullYear() + RETENTION_YEARS);
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: data,
      ContentType: 'application/x-ndjson',
      IfNoneMatch: '*',
      ObjectLockMode: 'COMPLIANCE',
      ObjectLockRetainUntilDate: keepUntil,
    });
    await callS3(
      this.s3.send(command).catch((error: unknown) => {
        const status = error instanceof S3ServiceException && error.$metadata.httpStatusCode;
        if (status !== ALREADY_THERE) throw error;
      }),
    );
  }
}
