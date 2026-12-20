import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import type { INestApplication, ModuleMetadata } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer } from '@testcontainers/redis';
import { decodeJwt } from 'jose';
import request from 'supertest';
import { vi } from 'vitest';
import { AppConfigModule } from '../app-config/app-config.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { StepUpService } from '../auth/step-up.service.js';
import { APP_OPTIONS, configureApp } from '../configure-app.js';
import { DatabaseModule } from '../database/database.module.js';
import { PrismaService } from '../database/prisma.service.js';
import { PORT_REGISTRY } from '../integrations/adapter-registry.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { MockOtpAdapter } from '../integrations/mock/mock-otp.adapter.js';
import { MockSmsAdapter } from '../integrations/mock/mock-sms.adapter.js';
import { JobsModule } from '../jobs/jobs.module.js';
import { RedisModule } from '../redis/redis.module.js';
import { RedisService } from '../redis/redis.service.js';

const PRISMA_CLI = createRequire(import.meta.url).resolve('prisma/build/index.js');
export const JWT_SECRET = 'test-jwt-secret-that-is-long-enough';
export const PHONE = { deviceId: 'device-phone', deviceModel: 'Pixel 9', platform: 'ANDROID' };

/** The API with the mock adapters and real PostgreSQL and Redis containers, for integration tests. */
export class TestApi {
  /** For everyone who registered, as if they entered their PIN just now. */
  private readonly stepUps = new Map<string, string>();

  private constructor(
    readonly app: INestApplication,
    readonly prisma: PrismaService,
    private readonly sms: MockOtpAdapter,
    private readonly stopContainers: () => Promise<unknown>,
  ) {}

  static async start(features: NonNullable<ModuleMetadata['imports']> = []): Promise<TestApi> {
    const [postgres, redis] = await Promise.all([
      new PostgreSqlContainer('postgres:17-alpine').start(),
      new RedisContainer('redis:8-alpine').start(),
    ]);
    vi.stubEnv('DATABASE_URL', postgres.getConnectionUri());
    vi.stubEnv('REDIS_URL', redis.getConnectionUrl());
    vi.stubEnv('OTP_SECRET', 'test-secret');
    vi.stubEnv('JWT_SECRET', JWT_SECRET);
    vi.stubEnv('POLICY_NUMBER_KEY', Buffer.alloc(32, 7).toString('base64'));
    vi.stubEnv('MAIN_BRANCH_ID', 'BR-AMP');
    vi.stubEnv('DOCTOR_VISIT_URL', 'https://doctor.example/visit');
    execFileSync(process.execPath, [PRISMA_CLI, 'migrate', 'deploy'], { stdio: 'pipe' });

    const builder = Test.createTestingModule({
      imports: [
        DatabaseModule,
        RedisModule,
        AuditModule,
        JobsModule,
        IntegrationsModule.forRoot({}),
        AppConfigModule,
        AuthModule,
        ...features,
      ],
    });
    // The adapters without their tracing wrapper, so that tests can make their methods fail.
    for (const { port, adapters } of Object.values(PORT_REGISTRY)) {
      builder
        .overrideProvider(port)
        .useFactory({ factory: (adapter: object) => adapter, inject: [adapters.mock] });
    }
    const app = (await builder.compile()).createNestApplication(APP_OPTIONS);
    configureApp(app);
    await app.init();
    return new TestApi(app, app.get(PrismaService), app.get(MockOtpAdapter), () =>
      Promise.all([postgres.stop(), redis.stop()]),
    );
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.stopContainers();
    vi.unstubAllEnvs();
  }

  /** Empties the database and Redis. Patients created in the mock hospital system stay there. */
  async reset(): Promise<void> {
    // Together, because a job of the last test may still be adding a refund.
    await this.emptyPayments();
    await this.prisma.dataRequest.deleteMany();
    await this.prisma.account.deleteMany();
    await this.prisma.syncPosition.deleteMany();
    await this.prisma.profile.deleteMany();
    await this.app.get(RedisService).flushdb();
  }

  /** That job may hold a lock that this needs and wait for ours. The database then stops one. */
  private async emptyPayments(triesLeft = 5): Promise<void> {
    try {
      await this.prisma.$executeRaw`TRUNCATE "payment_attempts", "refunds"`;
    } catch (error) {
      if (triesLeft === 0 || !String(error).includes('deadlock detected')) throw error;
      await this.emptyPayments(triesLeft - 1);
    }
  }

  /** As if the hour is over in which a number gets only 5 codes. */
  async forgetCodeLimits(): Promise<void> {
    const redis = this.app.get(RedisService);
    const prefix = redis.options.keyPrefix ?? '';
    const keys = await redis.keys(`${prefix}otp:*:sent`);
    for (const key of keys) await redis.del(key.slice(prefix.length));
  }

  /** A request under `/v1`, signed in when an access token is given. */
  call(
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    body?: object,
    accessToken?: string,
    profileId?: string,
  ) {
    const call = request(this.app.getHttpServer())[method](`/v1/${path}`);
    if (accessToken) call.set('Authorization', `Bearer ${accessToken}`);
    if (profileId) call.set('X-Profile-Id', profileId);
    const stepUp = accessToken && this.stepUps.get(accessToken);
    if (stepUp) call.set('X-Step-Up', stepUp);
    return body ? call.send(body) : call;
  }

  /** The service messages sent by SMS, without the codes. */
  get texts() {
    return this.app.get(MockSmsAdapter).sent;
  }

  /** The codes sent by SMS, oldest first. */
  get codes() {
    return this.sms.sent;
  }

  /** The code in the last SMS. */
  lastCode(): string {
    return this.sms.sent.at(-1)!.code;
  }

  async verifyMobile(mobile: string): Promise<string> {
    await this.call('post', 'auth/otp/request', { mobile, purpose: 'sign-in' }).expect(202);
    const body = { mobile, purpose: 'sign-in', code: this.lastCode() };
    return (await this.call('post', 'auth/otp/verify', body).expect(200)).body.verificationToken;
  }

  /** From now on, requests with this access token may do sensitive things. */
  async confirmIdentity({ accessToken, accountId }: { accessToken: string; accountId: string }) {
    const user = { accountId, sessionId: sessionOf(accessToken) };
    this.stepUps.set(accessToken, await this.app.get(StepUpService).issue(user));
  }

  /** Requests with this access token are again refused when they are sensitive. */
  forgetIdentity(accessToken: string): void {
    this.stepUps.delete(accessToken);
  }

  async register(person: { mobile: string; dateOfBirth: string }) {
    const body = registration(person, await this.verifyMobile(person.mobile));
    const { body: signedIn } = await this.call('post', 'auth/register', body).expect(201);
    await this.confirmIdentity(signedIn);
    return signedIn;
  }
}

function sessionOf(accessToken: string): string {
  return String(decodeJwt(accessToken).sid);
}

export function registration(person: { dateOfBirth: string }, verificationToken: string) {
  return {
    verificationToken,
    fullName: 'Asha Kumari',
    dateOfBirth: person.dateOfBirth,
    gender: 'female',
    acceptedTermsVersion: '1.0',
    acceptedPrivacyVersion: '1.0',
    device: PHONE,
  };
}
