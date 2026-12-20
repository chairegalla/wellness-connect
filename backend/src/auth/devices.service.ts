import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { RequestInfo } from './request-info.js';
import type { SignedIn } from './session.service.js';

/** The devices that are signed in to an account. Each has one session. */
@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list({ accountId, sessionId }: SignedIn) {
    const sessions = await this.prisma.session.findMany({
      where: { accountId, endedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastActiveAt: 'desc' },
    });
    return sessions.map((session) => ({
      id: session.id,
      model: session.deviceModel,
      platform: session.platform === 'IOS' ? 'ios' : 'android',
      location: session.location,
      signedInAt: session.createdAt.toISOString(),
      lastActiveAt: session.lastActiveAt.toISOString(),
      isCurrent: session.id === sessionId,
    }));
  }

  /** Signs a device out from another one. Safe to repeat. */
  async signOut(accountId: string, id: string, info: RequestInfo): Promise<void> {
    const session = await this.prisma.session.findUnique({ where: { id, accountId } });
    if (!session) {
      throw apiError(HttpStatus.NOT_FOUND, 'DEVICE_NOT_FOUND', 'This device was not found.');
    }
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({
        where: { id, endedAt: null },
        data: { endedAt: new Date(), endReason: 'SIGNED_OUT_REMOTELY' },
      });
      if (count === 0) return;
      // A lost phone may not go on showing messages about the patient.
      await tx.deviceToken.deleteMany({ where: { accountId, deviceId: session.deviceId } });
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'session.signed_out_remotely',
          entity: { type: 'session', id },
          ...info,
        },
        tx,
      );
    });
  }
}
