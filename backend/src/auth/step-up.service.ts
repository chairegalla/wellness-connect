import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpStatus, Injectable } from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { requireEnv } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { RequestInfo } from './request-info.js';
import { sessionEnded, type SignedIn } from './session.service.js';

export const STEP_UP_SECONDS = 5 * 60;
export const MAX_WRONG_PINS = 5;
/** The PIN is chosen right after signing in. Later, a stolen session could set its own. */
const SETUP_MS = 15 * 60_000;
const ISSUER = 'wellness-connect';
/** Another one than that of access tokens, so that neither passes for the other. */
const AUDIENCE = 'wellness-step-up';
const ALGORITHM = 'HS256';
const HASH_BYTES = 32;

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');
const derive = promisify<string, Buffer, number, Buffer>(scrypt);

/**
 * A fresh check of who holds the phone, before sensitive actions. The app sends the PIN, or after
 * a fingerprint the key that it made for this, and gets a token for the next 5 minutes.
 */
@Injectable()
export class StepUpService {
  private readonly key = new TextEncoder().encode(requireEnv('JWT_SECRET'));

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Saves the PIN and the key of a new session. Safe to repeat until the time for it is over. */
  async setUp({ sessionId }: SignedIn, pin: string, key: string): Promise<void> {
    const { count } = await this.prisma.session.updateMany({
      where: { id: sessionId, endedAt: null, createdAt: { gt: new Date(Date.now() - SETUP_MS) } },
      data: { pinHash: await hashPin(pin), stepUpKeyHash: hashKey(key), wrongPins: 0 },
    });
    if (count === 0) throw signInAgain();
  }

  async confirmPin(user: SignedIn, pin: string, info: RequestInfo): Promise<string> {
    const id = user.sessionId;
    // Counted before it is checked, so that many tries at the same moment gain nothing.
    const { count } = await this.prisma.session.updateMany({
      where: { id, endedAt: null, pinHash: { not: null }, wrongPins: { lt: MAX_WRONG_PINS } },
      data: { wrongPins: { increment: 1 } },
    });
    const session = await this.prisma.session.findUniqueOrThrow({ where: { id } });
    if (!session.pinHash) throw signInAgain();
    if (count === 0) throw sessionEnded();
    if (await isPin(pin, session.pinHash)) {
      await this.prisma.session.updateMany({ where: { id }, data: { wrongPins: 0 } });
      return this.issue(user);
    }
    const attemptsRemaining = MAX_WRONG_PINS - session.wrongPins;
    if (attemptsRemaining <= 0) {
      await this.endSession(user, info);
      throw sessionEnded();
    }
    throw apiError(HttpStatus.FORBIDDEN, 'WRONG_PIN', 'That PIN is not correct.', {
      attemptsRemaining,
    });
  }

  async confirmKey(user: SignedIn, key: string): Promise<string> {
    const session = await this.prisma.session.findUnique({
      where: { id: user.sessionId, stepUpKeyHash: hashKey(key) },
    });
    if (!session) throw signInAgain();
    return this.issue(user);
  }

  /** A token for this session only. */
  issue({ accountId, sessionId }: SignedIn): Promise<string> {
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: ALGORITHM })
      .setSubject(accountId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${STEP_UP_SECONDS}s`)
      .sign(this.key);
  }

  async isValid({ accountId, sessionId }: SignedIn, token: string | undefined): Promise<boolean> {
    if (!token) return false;
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: [ALGORITHM],
        issuer: ISSUER,
        audience: AUDIENCE,
      });
      return payload.sub === accountId && payload.sid === sessionId;
    } catch {
      return false;
    }
  }

  private async endSession({ accountId, sessionId }: SignedIn, info: RequestInfo): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({
        where: { id: sessionId, endedAt: null },
        data: { endedAt: new Date(), endReason: 'SIGNED_OUT' },
      });
      if (count === 0) return;
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'session.too_many_wrong_pins',
          outcome: 'DENIED',
          entity: { type: 'session', id: sessionId },
          ...info,
        },
        tx,
      );
    });
  }
}

/** The app then asks for the PIN or the fingerprint, and repeats the request. */
export const stepUpRequired = () =>
  apiError(HttpStatus.FORBIDDEN, 'STEP_UP_REQUIRED', 'Confirm with your PIN or fingerprint.');

const signInAgain = () =>
  apiError(
    HttpStatus.CONFLICT,
    'STEP_UP_NOT_SET',
    'Sign out and in again to choose a new PIN for this phone.',
  );

async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(pin, salt, HASH_BYTES)).toString('hex')}`;
}

async function isPin(pin: string, saved: string): Promise<boolean> {
  const [salt, hash] = saved.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derive(pin, salt!, HASH_BYTES), hash!);
}
