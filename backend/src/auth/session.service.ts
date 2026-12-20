import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Injectable, Logger, type HttpException } from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { requireEnv } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Platform, Prisma, Session, SessionEndReason } from '../generated/prisma/client.js';
import type { RequestInfo } from './request-info.js';
import { SessionAlertService } from './session-alert.service.js';

export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const SESSION_DAYS = 30;
const ISSUER = 'wellness-connect';
const AUDIENCE = 'wellness-app';
const ALGORITHM = 'HS256';
const MIN_SECRET_LENGTH = 32;

export interface SignedIn {
  accountId: string;
  sessionId: string;
}

export interface Device {
  deviceId: string;
  deviceModel: string;
  platform: Platform;
}

export interface SessionTokens {
  accessToken: string;
  accessTokenExpiresInSeconds: number;
  refreshToken: string;
}

/** One answer for every reason, so a caller learns nothing about a token that does not work. */
export function sessionEnded(): HttpException {
  return apiError(HttpStatus.UNAUTHORIZED, 'SESSION_ENDED', 'Sign in again to continue.');
}

/**
 * Sessions: a 15-minute access token, and a refresh token that works once and is replaced at each
 * use. The session ends 30 days after its last refresh.
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);
  private readonly key: Uint8Array;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly alerts: SessionAlertService,
  ) {
    const secret = requireEnv('JWT_SECRET');
    if (secret.length < MIN_SECRET_LENGTH) {
      throw new Error(`JWT_SECRET must have at least ${MIN_SECRET_LENGTH} characters.`);
    }
    this.key = new TextEncoder().encode(secret);
  }

  /** Signs a patient in, and tells them if the account was never used on this device before. */
  async signIn(accountId: string, device: Device, info: RequestInfo): Promise<SessionTokens> {
    const { deviceId } = device;
    const { tokens, session, isNew } = await this.prisma.$transaction(async (tx) => {
      const before = await tx.session.count({ where: { accountId, deviceId } });
      const started = await this.create(tx, accountId, device, info);
      if (before === 0) await this.alerts.addToInbox('new-device', started.session, tx);
      return { ...started, isNew: before === 0 };
    });
    if (isNew) await this.alerts.announce('new-device', session.id);
    return tokens;
  }

  /** Starts a session in the caller's transaction. It replaces any other one on the same device. */
  async start(
    tx: Prisma.TransactionClient,
    accountId: string,
    device: Device,
    info: RequestInfo,
  ): Promise<SessionTokens> {
    return (await this.create(tx, accountId, device, info)).tokens;
  }

  private async create(
    tx: Prisma.TransactionClient,
    accountId: string,
    device: Device,
    info: RequestInfo,
  ): Promise<{ tokens: SessionTokens; session: Session }> {
    await tx.session.updateMany({
      where: { accountId, deviceId: device.deviceId, endedAt: null },
      data: { endedAt: new Date(), endReason: 'SIGNED_OUT' },
    });
    const refresh = newRefreshToken();
    const session = await tx.session.create({
      data: {
        accountId,
        ...device,
        expiresAt: refresh.expiresAt,
        refreshTokens: { create: { tokenHash: refresh.hash, expiresAt: refresh.expiresAt } },
      },
    });
    await this.auditSession('session.started', accountId, session.id, info, tx);
    const tokens = await this.tokens({ accountId, sessionId: session.id }, refresh.token);
    return { tokens, session };
  }

  /**
   * Exchanges a refresh token for new tokens. A token that was already used may have been stolen,
   * and we cannot tell which holder is the patient, so every session of the account ends.
   */
  async refresh(refreshToken: string, info: RequestInfo): Promise<SessionTokens> {
    const now = new Date();
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(refreshToken) },
      include: { session: true },
    });
    if (!stored || stored.session.endedAt) throw sessionEnded();
    const { accountId, id: sessionId } = stored.session;

    if (stored.session.expiresAt <= now) {
      await this.prisma.session.updateMany({
        where: { id: sessionId, endedAt: null },
        data: { endedAt: now, endReason: 'EXPIRED' },
      });
      throw sessionEnded();
    }

    const next = newRefreshToken();
    const exchanged = await this.prisma.$transaction(async (tx) => {
      // Only one of two requests with the same token can make this change.
      const { count } = await tx.refreshToken.updateMany({
        where: { id: stored.id, usedAt: null },
        data: { usedAt: now },
      });
      if (count === 0) return false;
      const active = await tx.session.updateMany({
        where: { id: sessionId, endedAt: null },
        data: { lastActiveAt: now, expiresAt: next.expiresAt },
      });
      if (active.count === 0) throw sessionEnded();
      await tx.refreshToken.create({
        data: { sessionId, tokenHash: next.hash, expiresAt: next.expiresAt },
      });
      return true;
    });
    if (!exchanged) {
      await this.endAllAfterReuse(stored.session, info);
      throw sessionEnded();
    }
    return this.tokens({ accountId, sessionId }, next.token);
  }

  /**
   * Checks an access token. The session is looked up every time, so that signing out takes effect
   * at once instead of when the token expires.
   */
  async authenticate(accessToken: string): Promise<SignedIn> {
    let signedIn: SignedIn;
    try {
      const { payload } = await jwtVerify(accessToken, this.key, {
        algorithms: [ALGORITHM],
        issuer: ISSUER,
        audience: AUDIENCE,
      });
      signedIn = { accountId: String(payload.sub), sessionId: String(payload.sid) };
    } catch {
      throw sessionEnded();
    }
    const session = await this.prisma.session.findFirst({
      where: {
        id: signedIn.sessionId,
        accountId: signedIn.accountId,
        endedAt: null,
        expiresAt: { gt: new Date() },
        account: { status: 'ACTIVE' },
      },
      select: { id: true },
    });
    if (!session) throw sessionEnded();
    return signedIn;
  }

  async signOut({ accountId, sessionId }: SignedIn, info: RequestInfo): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({
        where: { id: sessionId, endedAt: null },
        data: { endedAt: new Date(), endReason: 'SIGNED_OUT' },
      });
      if (count > 0) {
        await this.auditSession('session.signed_out', accountId, sessionId, info, tx);
      }
    });
  }

  /** Signs every device out, in the caller's transaction. */
  async endAll(
    tx: Prisma.TransactionClient,
    accountId: string,
    endReason: SessionEndReason,
  ): Promise<void> {
    await tx.session.updateMany({
      where: { accountId, endedAt: null },
      data: { endedAt: new Date(), endReason },
    });
  }

  private async endAllAfterReuse(session: Session, info: RequestInfo): Promise<void> {
    const { accountId, id: sessionId } = session;
    this.logger.warn({ accountId, sessionId }, 'Security: used refresh token presented again');
    await this.prisma.$transaction(async (tx) => {
      await this.endAll(tx, accountId, 'TOKEN_REUSED');
      await this.auditSession('session.token_reused', accountId, sessionId, info, tx, 'DENIED');
      await this.alerts.addToInbox('signed-out-everywhere', session, tx);
    });
    await this.alerts.announce('signed-out-everywhere', sessionId);
  }

  private async auditSession(
    action: `session.${string}`,
    accountId: string,
    sessionId: string,
    info: RequestInfo,
    tx: Prisma.TransactionClient,
    outcome: 'SUCCESS' | 'DENIED' = 'SUCCESS',
  ): Promise<void> {
    const actor = { type: 'ACCOUNT' as const, id: accountId };
    await this.audit.record(
      { actor, action, outcome, entity: { type: 'session', id: sessionId }, ...info },
      tx,
    );
  }

  private async tokens(
    { accountId, sessionId }: SignedIn,
    refreshToken: string,
  ): Promise<SessionTokens> {
    const accessToken = await new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: ALGORITHM })
      .setSubject(accountId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TOKEN_SECONDS}s`)
      .sign(this.key);
    return { accessToken, accessTokenExpiresInSeconds: ACCESS_TOKEN_SECONDS, refreshToken };
  }
}

function newRefreshToken(): { token: string; hash: string; expiresAt: Date } {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  return { token, hash: hashToken(token), expiresAt };
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
