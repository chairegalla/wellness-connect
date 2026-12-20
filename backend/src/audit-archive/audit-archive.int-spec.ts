import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditService } from '../audit/audit.service.js';
import { AuditArchive } from '../integrations/ports/audit-archive.port.js';
import type { MockAuditArchiveAdapter } from '../integrations/mock/mock-audit-archive.adapter.js';
import { TestApi } from '../testing/test-api.js';
import { AuditArchiveModule } from './audit-archive.module.js';
import { AuditArchiveProcessor } from './audit-archive.processor.js';
import { AuditArchiveService, ROWS_PER_FILE } from './audit-archive.service.js';

const HOUR_AGO = () => new Date(Date.now() - 60 * 60_000);

describe('the copy of the audit log', () => {
  let api: TestApi;
  let service: AuditArchiveService;
  let archive: MockAuditArchiveAdapter;

  beforeAll(async () => {
    api = await TestApi.start([AuditArchiveModule]);
    // Only the tests start a copy, so that they can count the files.
    await api.app.get(AuditArchiveProcessor).worker.close();
    service = api.app.get(AuditArchiveService);
    archive = api.app.get(AuditArchive);
  }, 180_000);
  afterAll(() => api?.stop());
  beforeEach(async () => {
    // Nothing can empty the log itself, so each test goes on after the rows of the last one.
    await add(1);
    await service.copyNew();
    archive.files.clear();
  });

  const add = (count: number, occurredAt = HOUR_AGO()) =>
    api.prisma.auditLog.createMany({
      data: Array.from({ length: count }, () => ({
        actorType: 'SYSTEM' as const,
        action: 'test.row',
        occurredAt,
      })),
    });
  const rows = () =>
    [...archive.files.values()].flatMap((file) =>
      file
        .trimEnd()
        .split('\n')
        .map((line) => JSON.parse(line)),
    );

  it('copies every row once, in files by day', async () => {
    await add(ROWS_PER_FILE + 5);

    await service.copyNew();
    await service.copyNew();

    expect(archive.files.size).toBe(2);
    const day = HOUR_AGO().toISOString().slice(0, 10).replaceAll('-', '/');
    for (const key of archive.files.keys()) expect(key).toContain(`audit/${day}/`);
    const ids = rows().map(({ id }) => id);
    expect(new Set(ids).size).toBe(ROWS_PER_FILE + 5);
    expect(rows()[0]).toMatchObject({ action: 'test.row', actorType: 'SYSTEM' });
  });

  it('leaves nothing out after a failure', async () => {
    await add(3);
    vi.spyOn(archive, 'add').mockRejectedValueOnce(new Error('Down'));
    await expect(service.copyNew()).rejects.toThrow('Down');

    await service.copyNew();

    expect(rows()).toHaveLength(3);
  });

  // Last, because its newest row holds up every later one.
  it('waits with the newest rows, because an earlier one may still be on its way', async () => {
    await add(2);
    await api.app.get(AuditService).record({ actor: { type: 'SYSTEM' }, action: 'test.new' });

    await service.copyNew();

    expect(rows().map(({ action }) => action)).toEqual(['test.row', 'test.row']);
  });
});
