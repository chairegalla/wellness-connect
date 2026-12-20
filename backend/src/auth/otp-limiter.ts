import { createHmac } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { requireEnv } from '../config/env.js';
import { RedisService } from '../redis/redis.service.js';
import { OtpLimitException } from './otp.errors.js';
import type { PhoneInfo } from './request-info.js';

export const LIMIT_SECONDS = 60 * 60;
export const CODES_PER_NUMBER = 5;
/** Enough to add a whole family, whose members each get a code on their own number. */
export const NUMBERS_PER_DEVICE = 10;
/** Higher, because mobile networks and the hospital's Wi-Fi put many patients behind one address. */
export const NUMBERS_PER_ADDRESS = 50;

/** KEYS: counter. ARGV: limit, seconds. Returns 0, or the seconds until the next code. */
const COUNT_CODE = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
if count <= tonumber(ARGV[1]) then return 0 end
return math.max(redis.call('TTL', KEYS[1]), 1)
`;

/** Not below zero, and never a counter without an end. */
const GIVE_BACK = `
if tonumber(redis.call('GET', KEYS[1]) or '0') > 0 then redis.call('DECR', KEYS[1]) end
`;

/**
 * Counts the different numbers of one source. KEYS: numbers, block. ARGV: number, limit, seconds.
 * Returns the seconds it is blocked, and 1 if the block starts now.
 */
const COUNT_NUMBER = `
local blockedFor = redis.call('TTL', KEYS[2])
if blockedFor > 0 then return {blockedFor, 0} end
redis.call('SADD', KEYS[1], ARGV[1])
if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[3]) end
if redis.call('SCARD', KEYS[1]) <= tonumber(ARGV[2]) then return {0, 0} end
redis.call('SET', KEYS[2], '1', 'EX', ARGV[3])
redis.call('DEL', KEYS[1])
return {tonumber(ARGV[3]), 1}
`;

type Source = { kind: 'device' | 'address'; value: string; limit: number };

/** Limits how many codes are sent: each one costs money, and can be used to annoy someone. */
@Injectable()
export class OtpLimiter {
  private readonly logger = new Logger(OtpLimiter.name);
  private readonly secret = requireEnv('OTP_SECRET');

  constructor(
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  /** Counts one code for this number, or throws if there were too many. */
  async take(mobile: string, phone: PhoneInfo): Promise<void> {
    for (const source of sourcesOf(phone)) await this.checkSource(source, mobile, phone);
    const wait = Number(
      await this.redis.eval(COUNT_CODE, 1, this.codesKey(mobile), CODES_PER_NUMBER, LIMIT_SECONDS),
    );
    if (wait > 0) throw new OtpLimitException(wait);
  }

  /** For a code that could not be sent, so that a failing SMS provider locks nobody out. */
  async giveBack(mobile: string): Promise<void> {
    await this.redis.eval(GIVE_BACK, 1, this.codesKey(mobile));
  }

  private async checkSource({ kind, value, limit }: Source, mobile: string, phone: PhoneInfo) {
    const base = `otp:{${this.hash(kind, value)}}`;
    const [blockedFor, isNew] = (await this.redis.eval(
      COUNT_NUMBER,
      2,
      `${base}:numbers`,
      `${base}:blocked`,
      this.hash('mobile', mobile),
      limit,
      LIMIT_SECONDS,
    )) as [number, number];
    if (blockedFor === 0) return;
    if (isNew) {
      this.logger.warn({ kind, limit }, 'Security: codes were requested for many numbers');
      await this.audit.record({
        actor: { type: 'SYSTEM', id: 'otp-limiter' },
        action: 'otp.bulk_requests_blocked',
        outcome: 'DENIED',
        ipAddress: phone.ipAddress,
        metadata: { kind, limit },
      });
    }
    throw new OtpLimitException(blockedFor);
  }

  private codesKey(mobile: string): string {
    return `otp:{${this.hash('mobile', mobile)}}:sent`;
  }

  private hash(...parts: string[]): string {
    return createHmac('sha256', this.secret).update(parts.join('|')).digest('hex');
  }
}

function sourcesOf({ deviceId, ipAddress }: PhoneInfo): Source[] {
  const sources: Source[] = [];
  if (deviceId) sources.push({ kind: 'device', value: deviceId, limit: NUMBERS_PER_DEVICE });
  const network = ipAddress && networkOf(ipAddress);
  if (network) sources.push({ kind: 'address', value: network, limit: NUMBERS_PER_ADDRESS });
  return sources;
}

const ownNetworks = new BlockList();
ownNetworks.addSubnet('10.0.0.0', 8);
ownNetworks.addSubnet('172.16.0.0', 12);
ownNetworks.addSubnet('192.168.0.0', 16);
ownNetworks.addSubnet('127.0.0.0', 8);
ownNetworks.addSubnet('fc00::', 7, 'ipv6');
ownNetworks.addAddress('::1', 'ipv6');

/**
 * The address to count. One home or phone has a whole /64 of IPv6 addresses, so they count as one.
 * None for an address of our own network: that is a proxy, and blocking it would block everyone.
 */
export function networkOf(ipAddress: string): string | undefined {
  const address = ipAddress.replace(/^::ffff:(?=\d+\.)/i, '');
  const version = isIP(address);
  if (version === 0) return undefined;
  if (ownNetworks.check(address, version === 6 ? 'ipv6' : 'ipv4')) return undefined;
  if (version === 4) return address;
  const [head = '', tail] = address.toLowerCase().split('::');
  const start = head.split(':').filter(Boolean);
  const end = tail?.split(':').filter(Boolean) ?? [];
  const zeros = Array.from({ length: Math.max(8 - start.length - end.length, 0) }, () => '0');
  const groups = [...start, ...(tail === undefined ? [] : zeros), ...end];
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':');
}
