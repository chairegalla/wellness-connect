import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { requireEnv } from '../config/env.js';
import { OtpSender, otpText, type OtpPurpose } from '../integrations/ports/otp.port.js';
import { RedisService } from '../redis/redis.service.js';
import { OtpLimiter } from './otp-limiter.js';
import {
  OtpExpiredException,
  OtpIncorrectException,
  OtpLockedException,
  OtpNotSentException,
  VerificationExpiredException,
} from './otp.errors.js';
import type { PhoneInfo } from './request-info.js';

const CODE_DIGITS = 6;
export const CODE_TTL_SECONDS = 5 * 60;
export const MAX_ATTEMPTS = 5;
export const LOCK_SECONDS = 15 * 60;
/** Wrong codes are forgotten after this long without another one. */
const FAILURE_MEMORY_SECONDS = 60 * 60;
/** Long enough to fill in the registration form. */
export const VERIFICATION_TTL_SECONDS = 15 * 60;

/** Either one can be used to sign in or to register: the patient may not know which they need. */
const SIGN_IN_PURPOSES = new Set<OtpPurpose>(['sign-in', 'registration']);

/**
 * Checks a code in one step, so that guesses sent at the same moment are all counted.
 * KEYS: code, failures, lock. ARGV: hash, attempt limit, lock seconds, failure memory seconds.
 */
const CHECK_CODE = `
local lockedFor = redis.call('TTL', KEYS[3])
if lockedFor > 0 then return {'locked', lockedFor} end
local expected = redis.call('GET', KEYS[1])
if not expected then return {'expired', 0} end
if expected == ARGV[1] then
  redis.call('DEL', KEYS[1], KEYS[2])
  return {'correct', 0}
end
local failures = redis.call('INCR', KEYS[2])
redis.call('EXPIRE', KEYS[2], ARGV[4])
local limit = tonumber(ARGV[2])
if failures < limit then return {'incorrect', limit - failures} end
redis.call('SET', KEYS[3], '1', 'EX', ARGV[3])
redis.call('DEL', KEYS[1], KEYS[2])
return {'locked-now', tonumber(ARGV[3])}
`;

type CheckResult = ['correct' | 'incorrect' | 'expired' | 'locked' | 'locked-now', number];

/** Proof that someone entered the code sent to this mobile number. */
export interface VerifiedMobile {
  mobile: string;
  purpose: OtpPurpose;
}

/**
 * One-time passwords. Everything is kept in Redis and expires by itself. Codes, and the mobile
 * numbers in key names, are stored only as keyed hashes: a 6-digit code has so few possible values
 * that a plain hash could be reversed at once.
 */
@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);
  private readonly secret = requireEnv('OTP_SECRET');

  constructor(
    private readonly redis: RedisService,
    private readonly sender: OtpSender,
    private readonly limiter: OtpLimiter,
  ) {}

  /** Sends a new code, which replaces any earlier one for the same number and purpose. */
  async request(mobile: string, purpose: OtpPurpose, phone: PhoneInfo): Promise<void> {
    const keys = this.keysFor(mobile, purpose);
    const lockedFor = await this.redis.ttl(keys.lock);
    if (lockedFor > 0) throw new OtpLockedException(lockedFor);
    await this.limiter.take(mobile, phone);

    const code = randomInt(10 ** CODE_DIGITS)
      .toString()
      .padStart(CODE_DIGITS, '0');
    await this.redis.set(
      keys.code,
      this.hash('code', mobile, purpose, code),
      'EX',
      CODE_TTL_SECONDS,
    );
    try {
      await this.sender.send({ mobile, code, purpose, text: otpText(purpose, code) });
    } catch (error) {
      this.logger.error({ err: error, purpose }, 'OTP not sent');
      await this.limiter.giveBack(mobile);
      throw new OtpNotSentException();
    }
  }

  /** Checks a code and returns a single-use token for the step that follows, such as registration. */
  async verify(mobile: string, purpose: OtpPurpose, code: string): Promise<string> {
    await this.check(mobile, purpose, code);
    return this.issueVerification({ mobile, purpose });
  }

  /**
   * Uses up a code, or throws if it is wrong. The attempt limit is per mobile number, so asking for
   * a new code does not reset it.
   */
  async check(mobile: string, purpose: OtpPurpose, code: string): Promise<void> {
    const keys = this.keysFor(mobile, purpose);
    const [outcome, value] = (await this.redis.eval(
      CHECK_CODE,
      3,
      keys.code,
      keys.failures,
      keys.lock,
      this.hash('code', mobile, purpose, code),
      MAX_ATTEMPTS,
      LOCK_SECONDS,
      FAILURE_MEMORY_SECONDS,
    )) as CheckResult;

    switch (outcome) {
      case 'correct':
        return;
      case 'incorrect':
        throw new OtpIncorrectException(value);
      case 'expired':
        throw new OtpExpiredException();
      case 'locked-now':
        this.logger.warn({ purpose }, 'OTP locked after too many incorrect codes');
        throw new OtpLockedException(value);
      case 'locked':
        throw new OtpLockedException(value);
    }
  }

  /**
   * Uses up a token from `verify` to sign in or register. If `action` fails the token works again
   * for the rest of its time, so the patient can correct a detail without needing another SMS.
   */
  async useVerification<T>(
    token: string,
    action: (verified: VerifiedMobile) => Promise<T>,
  ): Promise<T> {
    const key = verificationKey(token);
    const results = await this.redis.multi().ttl(key).getdel(key).exec();
    const [ttl, stored] = (results ?? []).map(([, value]) => value) as [number, string | null];
    const verified = stored ? (JSON.parse(stored) as VerifiedMobile) : null;
    if (!stored || !verified || !SIGN_IN_PURPOSES.has(verified.purpose)) {
      throw new VerificationExpiredException();
    }
    try {
      return await action(verified);
    } catch (error) {
      if (ttl > 0) await this.redis.set(key, stored, 'EX', ttl);
      throw error;
    }
  }

  private async issueVerification(verified: VerifiedMobile): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.redis.set(
      verificationKey(token),
      JSON.stringify(verified),
      'EX',
      VERIFICATION_TTL_SECONDS,
    );
    return token;
  }

  private keysFor(mobile: string, purpose: OtpPurpose) {
    // The braces keep one number's keys together if Redis is ever run as a cluster.
    const base = `otp:{${this.hash('mobile', mobile)}}`;
    return {
      code: `${base}:code:${purpose}`,
      failures: `${base}:failures`,
      lock: `${base}:lock`,
    };
  }

  private hash(...parts: string[]): string {
    return createHmac('sha256', this.secret).update(parts.join('|')).digest('hex');
  }
}

function verificationKey(token: string): string {
  return `otp:verified:${createHash('sha256').update(token).digest('hex')}`;
}
