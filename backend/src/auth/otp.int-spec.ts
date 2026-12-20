import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { MockOtpAdapter } from '../integrations/mock/mock-otp.adapter.js';
import { otpText } from '../integrations/ports/otp.port.js';
import { RedisModule } from '../redis/redis.module.js';
import { RedisService } from '../redis/redis.service.js';
import { configureApp } from '../configure-app.js';
import { AuditService } from '../audit/audit.service.js';
import {
  CODES_PER_NUMBER,
  LIMIT_SECONDS,
  NUMBERS_PER_ADDRESS,
  NUMBERS_PER_DEVICE,
  OtpLimiter,
} from './otp-limiter.js';
import { OtpController } from './otp.controller.js';
import { CODE_TTL_SECONDS, LOCK_SECONDS, OtpService } from './otp.service.js';

const MOBILE = '+919000000001';
const OTHER_MOBILE = '+919000000002';
const PREFIX = 'wellness:';

describe('one-time passwords', () => {
  let container: StartedRedisContainer;
  let app: INestApplication;
  let redis: RedisService;
  let otp: OtpService;
  let sms: MockOtpAdapter;
  const audit = { record: vi.fn(async () => undefined) };

  beforeAll(async () => {
    container = await new RedisContainer('redis:8-alpine').start();
    vi.stubEnv('REDIS_URL', container.getConnectionUrl());
    vi.stubEnv('OTP_SECRET', 'test-secret');
    vi.stubEnv('TRUSTED_PROXIES', '1');
    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule, IntegrationsModule.forRoot({})],
      controllers: [OtpController],
      providers: [OtpService, OtpLimiter, { provide: AuditService, useValue: audit }],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    redis = app.get(RedisService);
    otp = app.get(OtpService);
    sms = app.get(MockOtpAdapter);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await container?.stop();
    vi.unstubAllEnvs();
  });

  beforeEach(async () => {
    await redis.flushdb();
    sms.sent.length = 0;
    audit.record.mockClear();
  });

  const post = (path: string, body: object) =>
    request(app.getHttpServer()).post(`/v1/auth/otp/${path}`).send(body);
  const verify = (code: string, mobile = MOBILE) =>
    post('verify', { mobile, purpose: 'sign-in', code });

  async function sendCode(mobile = MOBILE, purpose = 'sign-in'): Promise<string> {
    await post('request', { mobile, purpose }).expect(202);
    return sms.sent.at(-1)!.code;
  }

  /** A code that is certain to be wrong. */
  const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

  /** Makes matching keys expire now, instead of waiting for them. */
  async function expire(match: string): Promise<void> {
    const keys = (await redis.keys(`${PREFIX}*`)).filter((key) => key.includes(match));
    expect(keys).toHaveLength(1);
    await redis.del(keys[0]!.slice(PREFIX.length));
  }

  async function lock(): Promise<void> {
    const code = await sendCode();
    for (let i = 0; i < 5; i++) await verify(wrong(code));
  }

  it('sends a 6-digit code and accepts it once', async () => {
    const sent = await post('request', { mobile: MOBILE, purpose: 'sign-in' }).expect(202);
    expect(sent.body).toEqual({ expiresInSeconds: 300 });
    expect(sms.sent).toEqual([
      {
        mobile: MOBILE,
        purpose: 'sign-in',
        code: expect.stringMatching(/^\d{6}$/),
        text: expect.stringMatching(/^\d{6} is your .*Hospital staff never ask for it\.$/),
      },
    ]);
    const { code } = sms.sent[0]!;

    const verified = await verify(code).expect(200);
    const use = () => otp.useVerification(verified.body.verificationToken, async (value) => value);
    await expect(use()).resolves.toEqual({ mobile: MOBILE, purpose: 'sign-in' });
    await expect(use()).rejects.toThrow('Verify your mobile number again.');

    const again = await verify(code).expect(400);
    expect(again.body.code).toBe('OTP_EXPIRED');
  });

  it('stores neither the code nor the mobile number in readable form', async () => {
    const code = await sendCode();
    const keys = await redis.keys(`${PREFIX}*`);
    const key = keys.find((name) => name.includes(':code:'));
    const value = await redis.get(key!.slice(PREFIX.length));

    expect(keys.join()).not.toContain('9000000001');
    expect(value).toMatch(/^[0-9a-f]{64}$/);
    expect(value).not.toContain(code);
  });

  it('rejects a wrong code and says how many attempts remain', async () => {
    const code = await sendCode();

    for (const attemptsRemaining of [4, 3]) {
      const response = await verify(wrong(code)).expect(400);
      expect(response.body).toMatchObject({ code: 'OTP_INCORRECT', attemptsRemaining });
    }
    await verify(code).expect(200);
  });

  it('starts counting again after a correct code', async () => {
    await verify(wrong(await sendCode()));
    await verify(await sendCode()).expect(200);

    const response = await verify(wrong(await sendCode())).expect(400);
    expect(response.body.attemptsRemaining).toBe(4);
  });

  it('rejects a code after 5 minutes', async () => {
    const code = await sendCode();
    const [key] = await redis.keys(`${PREFIX}*:code:*`);
    const ttl = await redis.ttl(key!.slice(PREFIX.length));
    expect(ttl).toBeGreaterThan(CODE_TTL_SECONDS - 10);
    expect(ttl).toBeLessThanOrEqual(CODE_TTL_SECONDS);

    await expire(':code:');
    const response = await verify(code).expect(400);
    expect(response.body.code).toBe('OTP_EXPIRED');
  });

  it('accepts only the latest code, for the purpose it was sent for', async () => {
    const first = await sendCode();
    let second = await sendCode();
    while (second === first) second = await sendCode();

    await verify(first).expect(400);
    const other = await post('verify', { mobile: MOBILE, purpose: 'registration', code: second });
    expect(other.body.code).toBe('OTP_EXPIRED');
    await verify(second).expect(200);
  });

  it('locks the number for 15 minutes after 5 wrong codes, even for the right code', async () => {
    const code = await sendCode();
    for (let i = 0; i < 4; i++) await verify(wrong(code)).expect(400);

    const fifth = await verify(wrong(code)).expect(429);
    expect(fifth.body).toMatchObject({ code: 'OTP_LOCKED', retryAfterSeconds: LOCK_SECONDS });
    await verify(code).expect(429);

    const sentBefore = sms.sent.length;
    const resend = await post('request', { mobile: MOBILE, purpose: 'registration' }).expect(429);
    expect(resend.body.retryAfterSeconds).toBeGreaterThan(LOCK_SECONDS - 10);
    expect(sms.sent).toHaveLength(sentBefore);
  });

  it('does not lock other numbers, and unlocks when the time is up', async () => {
    await lock();
    await verify(await sendCode(OTHER_MOBILE), OTHER_MOBILE).expect(200);

    await expire(':lock');
    await verify(await sendCode()).expect(200);
  });

  it('keeps counting wrong codes when a new code is requested', async () => {
    for (let i = 0; i < 4; i++) await verify(wrong(await sendCode())).expect(400);

    await verify(wrong(await sendCode())).expect(429);
  });

  it('counts every guess when many arrive at the same moment', async () => {
    const code = await sendCode();
    const responses = await Promise.all(Array.from({ length: 20 }, () => verify(wrong(code))));

    expect(responses.filter((response) => response.status === 400)).toHaveLength(4);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(16);
  });

  it('reports a failed SMS without giving away the reason', async () => {
    vi.spyOn(sms.sent, 'push').mockImplementationOnce(() => {
      throw new Error('gateway key invalid');
    });

    const response = await post('request', { mobile: MOBILE, purpose: 'sign-in' }).expect(503);
    expect(response.body.code).toBe('OTP_NOT_SENT');
    expect(response.text).not.toContain('gateway');
  });

  it.each([
    ['a number without its country code', { mobile: '9000000001', purpose: 'sign-in' }, 'mobile'],
    ['a foreign number', { mobile: '+14155550100', purpose: 'sign-in' }, 'mobile'],
    ['a purpose that needs a session', { mobile: MOBILE, purpose: 'mobile-change' }, 'purpose'],
  ])('refuses %s', async (_label, body, field) => {
    const response = await post('request', body).expect(400);

    expect(response.body).toMatchObject({ code: 'INVALID_REQUEST', fields: [field] });
    expect(response.text).not.toContain(body.mobile);
    expect(sms.sent).toHaveLength(0);
  });

  describe('limits', () => {
    type From = { device?: string; address?: string };
    const numberAt = (index: number) => `+9198${String(index).padStart(8, '0')}`;
    const ask = (mobile: string, { device, address }: From = {}) => {
      const call = post('request', { mobile, purpose: 'sign-in' });
      if (device) call.set('X-Device-Id', device);
      if (address) call.set('X-Forwarded-For', address);
      return call;
    };
    /** Asks once for each of so many different numbers, and expects a code for all of them. */
    async function askForMany(count: number, from: From): Promise<void> {
      const calls = Array.from({ length: count }, (_, index) => ask(numberAt(index), from));
      expect((await Promise.all(calls)).every(({ status }) => status === 202)).toBe(true);
    }

    it('refuses the sixth code for a number within an hour, for every purpose together', async () => {
      for (let i = 0; i < CODES_PER_NUMBER - 1; i++) await ask(MOBILE).expect(202);
      const { code } = sms.sent.at(-1)!;
      await post('request', { mobile: MOBILE, purpose: 'registration' }).expect(202);

      const sixth = await ask(MOBILE).expect(429);

      expect(sixth.body.code).toBe('OTP_LIMIT_REACHED');
      expect(sixth.body.retryAfterSeconds).toBeGreaterThan(LIMIT_SECONDS - 60);
      expect(sixth.body.retryAfterSeconds).toBeLessThanOrEqual(LIMIT_SECONDS);
      expect(sms.sent).toHaveLength(CODES_PER_NUMBER);
      await ask(OTHER_MOBILE).expect(202);
      // The last code still works.
      await verify(code).expect(200);
    });

    it('sends codes again when the hour is over', async () => {
      for (let i = 0; i < CODES_PER_NUMBER; i++) await ask(MOBILE).expect(202);
      await ask(MOBILE).expect(429);
      await expire(':sent');

      await ask(MOBILE).expect(202);
    });

    it('counts requests that arrive at the same moment', async () => {
      const responses = await Promise.all(Array.from({ length: 20 }, () => ask(MOBILE)));

      expect(responses.filter(({ status }) => status === 202)).toHaveLength(CODES_PER_NUMBER);
    });

    it('does not count a code that could not be sent', async () => {
      for (let i = 0; i < CODES_PER_NUMBER + 1; i++) {
        vi.spyOn(sms.sent, 'push').mockImplementationOnce(() => {
          throw new Error('gateway down');
        });
        await ask(MOBILE).expect(503);
      }

      await ask(MOBILE).expect(202);
    });

    it('blocks a device that asks for many numbers, and raises an alert once', async () => {
      const from = { device: 'device-1', address: '49.36.10.20' };
      await askForMany(NUMBERS_PER_DEVICE, from);
      // The same numbers again are no new ones.
      await ask(numberAt(0), from).expect(202);
      expect(audit.record).not.toHaveBeenCalled();

      const blocked = await ask(numberAt(90), from).expect(429);
      expect(blocked.body).toMatchObject({ code: 'OTP_LIMIT_REACHED' });
      await ask(numberAt(0), from).expect(429);

      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'otp.bulk_requests_blocked',
          outcome: 'DENIED',
          ipAddress: '49.36.10.20',
          metadata: { kind: 'device', limit: NUMBERS_PER_DEVICE },
        }),
      );
      await ask(numberAt(0), { ...from, device: 'device-2' }).expect(202);
    });

    it('blocks an address, whatever device IDs are made up there', async () => {
      const address = '49.36.10.20';
      for (let i = 0; i < NUMBERS_PER_ADDRESS; i++) {
        await ask(numberAt(i), { device: `made-up-${i}`, address }).expect(202);
      }

      await ask(numberAt(90), { device: 'another', address }).expect(429);
      await ask(numberAt(90), { address: `1.2.3.4, ${address}` }).expect(429);
      await ask(numberAt(90), { address: '49.36.10.21' }).expect(202);
      expect(audit.record).toHaveBeenCalledTimes(1);
    });

    it('never blocks an address of our own network, such as a load balancer', async () => {
      await askForMany(NUMBERS_PER_ADDRESS + 1, { address: '10.0.3.4' });
    });

    it('tells a family member, unlike others, whom to give the code to', () => {
      expect(otpText('family-link', '123456')).toContain('Give it only to them');
      for (const purpose of ['sign-in', 'family-link'] as const)
        expect(otpText(purpose, '123456')).toContain('Hospital staff never ask for it.');
    });
  });
});
