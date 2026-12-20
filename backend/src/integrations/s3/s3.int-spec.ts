import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { describeFileStorageContract } from '../contracts/file-storage.contract.js';
import { expectPortError } from '../contracts/helpers.js';
import { S3AuditArchiveAdapter } from './s3-audit-archive.adapter.js';
import { createS3Client } from './s3-client.js';
import { S3FileStorageAdapter } from './s3-file-storage.adapter.js';

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const ARCHIVE = { Bucket: 'audit' };

/** Against Moto, which behaves like S3 and also refuses to delete what is locked. */
describe('Amazon S3', () => {
  let container: StartedTestContainer;
  let s3: S3Client;

  beforeAll(async () => {
    container = await new GenericContainer('motoserver/moto:5.1.4')
      .withExposedPorts(5000)
      .withWaitStrategy(Wait.forListeningPorts())
      .start();
    const address = `http://${container.getHost()}:${container.getMappedPort(5000)}`;
    vi.stubEnv('S3_ENDPOINT', address);
    vi.stubEnv('AWS_REGION', 'ap-south-1');
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'test');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test');
    vi.stubEnv('FILE_STORAGE_BUCKET', 'files');
    vi.stubEnv('AUDIT_ARCHIVE_BUCKET', ARCHIVE.Bucket);
    s3 = createS3Client();
    const CreateBucketConfiguration = { LocationConstraint: 'ap-south-1' } as const;
    await s3.send(new CreateBucketCommand({ Bucket: 'files', CreateBucketConfiguration }));
    await s3.send(
      new CreateBucketCommand({
        ...ARCHIVE,
        CreateBucketConfiguration,
        ObjectLockEnabledForBucket: true,
      }),
    );
  }, 180_000);

  afterAll(async () => {
    await container?.stop();
    vi.unstubAllEnvs();
  });

  describeFileStorageContract('S3', () => ({
    adapter: new S3FileStorageAdapter(),
    download: async (link) => {
      const response = await fetch(link);
      return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
    },
  }));

  it('gives no link to a file that is not there, and always offers one as a download', async () => {
    const files = new S3FileStorageAdapter();
    await expectPortError(files.createLink('none', 60), 'NOT_FOUND');
    const data = new TextEncoder().encode('<script>');
    await files.save('a', { fileName: 'मेरा.html', contentType: 'text/html', data });

    const response = await fetch(await files.createLink('a', 60));

    expect(response.headers.get('content-disposition')).toMatch(/^attachment/);
    await expect(files.read('a')).resolves.toMatchObject({ fileName: 'मेरा.html' });
  });

  it('says so when S3 cannot be used', async () => {
    vi.stubEnv('FILE_STORAGE_BUCKET', 'files');
    vi.stubEnv('AUDIT_ARCHIVE_BUCKET', 'none');
    try {
      await expect(new S3AuditArchiveAdapter().add('x', 'y')).rejects.toThrow();
    } finally {
      vi.stubEnv('AUDIT_ARCHIVE_BUCKET', ARCHIVE.Bucket);
    }
  });

  describe('the audit archive', () => {
    const read = async (Key: string) =>
      (await s3.send(new GetObjectCommand({ ...ARCHIVE, Key }))).Body!.transformToString();

    it('keeps each file for 3 years, and nobody can delete it', async () => {
      const Key = 'audit/1.jsonl';
      await new S3AuditArchiveAdapter().add(Key, 'first');

      const lock = await s3.send(new HeadObjectCommand({ ...ARCHIVE, Key }));
      expect(lock.ObjectLockMode).toBe('COMPLIANCE');
      const keptFor = lock.ObjectLockRetainUntilDate!.getTime() - Date.now();
      expect(keptFor).toBeGreaterThan(3 * YEAR_MS - 60_000);

      const { Versions } = await s3.send(
        new ListObjectVersionsCommand({ ...ARCHIVE, Prefix: Key }),
      );
      const version = { ...ARCHIVE, Key, VersionId: Versions![0]!.VersionId };
      await expect(s3.send(new DeleteObjectCommand(version))).rejects.toThrow();
      await expect(
        s3.send(new DeleteObjectCommand({ ...version, BypassGovernanceRetention: true })),
      ).rejects.toThrow();
      await expect(read(Key)).resolves.toBe('first');
    });

    it('never replaces a file', async () => {
      const archive = new S3AuditArchiveAdapter();
      await archive.add('audit/2.jsonl', 'first');
      await archive.add('audit/2.jsonl', 'second');

      await expect(read('audit/2.jsonl')).resolves.toBe('first');
    });
  });
});
