import { InjectQueue } from '@nestjs/bullmq';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AuditService } from '../audit/audit.service.js';
import { OtpService } from '../auth/otp.service.js';
import type { RequestInfo, PhoneInfo } from '../auth/request-info.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { DataRequest, Prisma } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import { NotificationService } from '../notifications/notification.service.js';
import { buildArchive } from './export-archive.js';
import { ExportContentService } from './export-content.service.js';

export const EXPORT_QUEUE = 'data-export';
const HOUR_MS = 60 * 60 * 1000;
/** When the patient can expect it. It is usually ready within a minute. */
const READY_WITHIN_MS = 72 * HOUR_MS;
const AVAILABLE_MS = 7 * 24 * HOUR_MS;
/** Anyone with the link can open it, so it only lasts long enough to start the download. */
const LINK_SECONDS = 10 * 60;
const OTP_PURPOSE = 're-authentication';

export interface DataExportView {
  id: string;
  status: 'preparing' | 'ready';
  requestedAt: string;
  /** When it is ready at the latest. */
  readyBy: string;
  /** When the download ends. Null while it is being prepared. */
  expiresAt: string | null;
}

/** Copies of their data that patients ask for (DPDP Act). Building one is a job. */
@Injectable()
export class DataExportService {
  private readonly logger = new Logger(DataExportService.name);

  constructor(
    @InjectQueue(EXPORT_QUEUE) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly otp: OtpService,
    private readonly content: ExportContentService,
    private readonly storage: FileStorage,
    private readonly notifications: NotificationService,
  ) {}

  /** The export being prepared or ready to download, if there is one. */
  async current(
    accountId: string,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<DataExportView | null> {
    const request = await client.dataRequest.findFirst({
      where: { accountId, ...available() },
      orderBy: { requestedAt: 'desc' },
    });
    return request && view(request);
  }

  /** Asks for an export. While there is one already, that one is returned instead. */
  async request(accountId: string, info: RequestInfo): Promise<DataExportView> {
    const { existing, created } = await this.prisma.$transaction(async (tx) => {
      // One request at a time, so that two taps do not build two files.
      await tx.$queryRaw`SELECT "id" FROM "accounts" WHERE "id" = ${accountId}::uuid FOR UPDATE`;
      const existing = await this.current(accountId, tx);
      if (existing) return { existing, created: null };
      const created = await tx.dataRequest.create({
        data: { accountId, type: 'EXPORT', dueAt: new Date(Date.now() + READY_WITHIN_MS) },
      });
      await this.record('data_export.requested', created, info, tx);
      return { existing: null, created };
    });
    if (!created) return existing!;
    // Not awaited: the hourly sweep finds what is missed here.
    this.enqueue(created.id).catch((error: unknown) => {
      this.logger.error({ requestId: created.id, err: error }, 'Could not queue the data export');
    });
    return view(created);
  }

  /** Sends a code to the patient's own number. Each download needs a new one. */
  async requestCode(accountId: string, requestId: string, phone: PhoneInfo): Promise<void> {
    const { account } = await this.findReady(accountId, requestId);
    await this.otp.request(account.mobile!, OTP_PURPOSE, phone);
  }

  async download(
    accountId: string,
    requestId: string,
    code: string,
    info: RequestInfo,
  ): Promise<{ url: string; expiresInSeconds: number }> {
    const { account, ...request } = await this.findReady(accountId, requestId);
    await this.otp.check(account.mobile!, OTP_PURPOSE, code);
    const left = Math.floor((request.fileExpiresAt!.getTime() - Date.now()) / 1000);
    const expiresInSeconds = Math.max(1, Math.min(LINK_SECONDS, left));
    const url = await this.createLink(request, expiresInSeconds);
    await this.record('data_export.downloaded', request, info);
    return { url, expiresInSeconds };
  }

  /** Builds the file. Safe to repeat: the same request always writes the same file. */
  async build(requestId: string): Promise<void> {
    const request = await this.prisma.dataRequest.findUnique({
      where: { id: requestId },
      include: { account: true },
    });
    if (request?.type !== 'EXPORT' || request.status !== 'PENDING') return;
    const { accountId, account } = request;
    const fileKey = `exports/${requestId}.zip`;
    if (account.status !== 'ACTIVE') {
      // An earlier try may have stopped just after saving the file.
      await this.storage.delete(fileKey);
      await this.prisma.dataRequest.update({
        where: { id: requestId },
        data: { status: 'FAILED' },
      });
      return;
    }

    const now = new Date();
    await this.storage.save(fileKey, {
      fileName: `wellness-connect-data-${now.toISOString().slice(0, 10)}.zip`,
      contentType: 'application/zip',
      data: buildArchive(await this.content.gather(accountId)),
    });
    const notification = {
      accountId,
      category: 'ACCOUNT_SECURITY' as const,
      title: 'Your data is ready',
      body: 'You can download the copy of your data for 7 days.',
      deepLink: '/download-data',
    };
    const isDone = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.dataRequest.updateMany({
        where: { id: requestId, status: 'PENDING' },
        data: {
          status: 'COMPLETED',
          completedAt: now,
          fileKey,
          fileExpiresAt: new Date(now.getTime() + AVAILABLE_MS),
        },
      });
      if (count > 0) await this.notifications.addToInbox(notification, tx);
      return count > 0;
    });
    if (isDone) await this.notifications.sendPush(notification);
  }

  /** Restarts exports that are not done, and deletes files whose time is over. */
  async sweep(): Promise<void> {
    const now = new Date();
    const pending = await this.prisma.dataRequest.findMany({
      where: { type: 'EXPORT', status: 'PENDING' },
    });
    for (const { id, dueAt } of pending) {
      if (dueAt <= now) this.logger.error({ requestId: id }, 'Data export is overdue');
      await this.enqueue(id);
    }

    const ended = await this.prisma.dataRequest.findMany({
      where: {
        type: 'EXPORT',
        fileKey: { not: null },
        OR: [{ fileExpiresAt: { lte: now } }, { account: { status: { not: 'ACTIVE' } } }],
      },
    });
    for (const { id, fileKey } of ended) {
      await this.storage.delete(fileKey!);
      await this.prisma.dataRequest.update({ where: { id }, data: { fileKey: null } });
    }
  }

  private async createLink(request: DataRequest, expiresInSeconds: number): Promise<string> {
    try {
      return await this.storage.createLink(request.fileKey!, expiresInSeconds);
    } catch (error) {
      if (!(error instanceof PortError && error.code === 'NOT_FOUND')) throw error;
      // The file is lost. Forgetting it lets the patient ask for a new copy.
      await this.prisma.dataRequest.update({ where: { id: request.id }, data: { fileKey: null } });
      throw notAvailable();
    }
  }

  private async enqueue(requestId: string): Promise<void> {
    await this.queue.add('build', { requestId }, { deduplication: { id: requestId } });
  }

  private async findReady(accountId: string, id: string) {
    const request = await this.prisma.dataRequest.findFirst({
      where: { id, accountId, ...available(), status: 'COMPLETED' },
      include: { account: true },
    });
    if (!request) throw notAvailable();
    return request;
  }

  private async record(
    action: `data_export.${string}`,
    { id, accountId }: Pick<DataRequest, 'id' | 'accountId'>,
    info: RequestInfo,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const actor = { type: 'ACCOUNT' as const, id: accountId };
    const entity = { type: 'data_request', id };
    await this.audit.record({ actor, action, entity, ...info }, tx);
  }
}

function notAvailable() {
  return apiError(
    HttpStatus.NOT_FOUND,
    'EXPORT_NOT_AVAILABLE',
    'This download is no longer available. Ask for a new copy.',
  );
}

function available(): Prisma.DataRequestWhereInput {
  return {
    type: 'EXPORT',
    OR: [
      { status: 'PENDING' },
      { status: 'COMPLETED', fileKey: { not: null }, fileExpiresAt: { gt: new Date() } },
    ],
  };
}

function view({ id, status, requestedAt, dueAt, fileExpiresAt }: DataRequest): DataExportView {
  return {
    id,
    status: status === 'COMPLETED' ? 'ready' : 'preparing',
    requestedAt: requestedAt.toISOString(),
    readyBy: dueAt.toISOString(),
    expiresAt: fileExpiresAt?.toISOString() ?? null,
  };
}
