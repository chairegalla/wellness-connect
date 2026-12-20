import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { requireEnv } from '../../config/env.js';
import type { DocumentFile } from '../ports/common.js';
import { FileStorage } from '../ports/file-storage.port.js';
import { callS3, createS3Client } from './s3-client.js';

/** The bucket has to be private and encrypted with our own key by default. */
@Injectable()
export class S3FileStorageAdapter implements FileStorage {
  private readonly s3 = createS3Client();
  private readonly bucket = requireEnv('FILE_STORAGE_BUCKET');

  async save(key: string, { fileName, contentType, data }: DocumentFile): Promise<void> {
    const name = encodeURIComponent(fileName);
    const command = new PutObjectCommand({
      ...this.at(key),
      Body: data,
      ContentType: contentType,
      // Always a download: a file must not open as a page under the address of the bucket.
      ContentDisposition: `attachment; filename*=UTF-8''${name}`,
      Metadata: { name },
    });
    await callS3(this.s3.send(command));
  }

  async read(key: string): Promise<DocumentFile> {
    const file = await callS3(this.s3.send(new GetObjectCommand(this.at(key))));
    return {
      fileName: decodeURIComponent(file.Metadata?.name ?? ''),
      contentType: file.ContentType ?? 'application/octet-stream',
      data: await callS3(file.Body!.transformToByteArray()),
    };
  }

  async createLink(key: string, expiresInSeconds: number): Promise<string> {
    // Signing asks nobody, so a link to a file that is not there would only fail at the patient.
    await callS3(this.s3.send(new HeadObjectCommand(this.at(key))));
    return getSignedUrl(this.s3, new GetObjectCommand(this.at(key)), {
      expiresIn: expiresInSeconds,
    });
  }

  async delete(key: string): Promise<void> {
    await callS3(this.s3.send(new DeleteObjectCommand(this.at(key))));
  }

  private at(key: string) {
    return { Bucket: this.bucket, Key: key };
  }
}
