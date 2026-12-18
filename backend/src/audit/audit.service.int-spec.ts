import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { Test, type TestingModule } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DatabaseModule } from '../database/database.module.js';
import { PrismaService } from '../database/prisma.service.js';
import { REDACTED } from '../logging/redact.js';
import { AuditModule } from './audit.module.js';
import { AuditService } from './audit.service.js';

const PRISMA_CLI = createRequire(import.meta.url).resolve('prisma/build/index.js');
const PROFILE_ID = '0192f3a4-5b6c-7d8e-9f01-23456789abcd';

describe('AuditService', () => {
  let container: StartedPostgreSqlContainer;
  let moduleRef: TestingModule;
  let audit: AuditService;
  let prisma: PrismaService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:17-alpine').start();
    vi.stubEnv('DATABASE_URL', container.getConnectionUri());
    execFileSync(process.execPath, [PRISMA_CLI, 'migrate', 'deploy'], { stdio: 'pipe' });
    moduleRef = await Test.createTestingModule({
      imports: [DatabaseModule, AuditModule],
    }).compile();
    audit = moduleRef.get(AuditService);
    prisma = moduleRef.get(PrismaService);
  }, 180_000);

  afterAll(async () => {
    await moduleRef?.close();
    await container?.stop();
    vi.unstubAllEnvs();
  });

  it('writes who did what to which record, and when', async () => {
    await audit.record({
      actor: { type: 'ACCOUNT', id: 'acc-1' },
      action: 'report.viewed',
      profileId: PROFILE_ID,
      entity: { type: 'report', id: 'RPT-1001' },
      requestId: 'req-1',
      ipAddress: '203.0.113.7',
      metadata: { format: 'pdf' },
    });

    const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: 'report.viewed' } });
    expect(entry).toMatchObject({
      actorType: 'ACCOUNT',
      actorId: 'acc-1',
      outcome: 'SUCCESS',
      profileId: PROFILE_ID,
      entityType: 'report',
      entityId: 'RPT-1001',
      requestId: 'req-1',
      metadata: { format: 'pdf' },
    });
    expect(entry.ipAddress).toContain('203.0.113.7');
    expect(Math.abs(Date.now() - entry.occurredAt.getTime())).toBeLessThan(60_000);
  });

  it('records a denied attempt by a system job without optional details', async () => {
    await audit.record({
      actor: { type: 'SYSTEM', id: 'retention' },
      action: 'data.purged',
      outcome: 'DENIED',
    });

    await expect(
      prisma.auditLog.findFirstOrThrow({ where: { action: 'data.purged' } }),
    ).resolves.toMatchObject({ outcome: 'DENIED', profileId: null, metadata: null });
  });

  it('removes personal data from metadata', async () => {
    await audit.record({
      actor: { type: 'ACCOUNT', id: 'acc-1' },
      action: 'mobile.changed',
      metadata: { mobile: '+919000000001', note: 'was MRN-100001', attempts: 2 },
    });

    const entry = await prisma.auditLog.findFirstOrThrow({ where: { action: 'mobile.changed' } });
    expect(entry.metadata).toEqual({ mobile: REDACTED, note: `was ${REDACTED}`, attempts: 2 });
  });

  it('saves the entry only if the change it describes is saved', async () => {
    const change = prisma.$transaction(async (tx) => {
      await audit.record({ actor: { type: 'SYSTEM' }, action: 'link.created' }, tx);
      throw new Error('the change failed');
    });

    await expect(change).rejects.toThrow('the change failed');
    await expect(prisma.auditLog.count({ where: { action: 'link.created' } })).resolves.toBe(0);
  });

  it('throws when the entry cannot be written', async () => {
    await expect(
      audit.record({ actor: { type: 'SYSTEM' }, action: 'bad.entry', profileId: 'not-a-uuid' }),
    ).rejects.toThrow();
  });
});
