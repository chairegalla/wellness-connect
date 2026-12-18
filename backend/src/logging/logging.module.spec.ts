import { Body, Controller, Logger, Post, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Logger as PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LoggingModule } from './logging.module.js';
import { REDACTED } from './redact.js';

const PATIENT = {
  fullName: 'Lakshmi Prasanna Rao',
  mobile: '+919000000001',
  dateOfBirth: '1986-03-14',
  patientId: 'MRN-100001',
  allergies: ['Penicillin'],
  otp: '482913',
  refreshToken: 'refresh-token-value',
};
const SECRETS = [
  ...Object.values(PATIENT).flat(),
  '9000000001',
  'bearer-token-value',
  'query-value',
];

@Controller()
class TestController {
  private readonly logger = new Logger(TestController.name);

  @Post('log')
  log(@Body() body: typeof PATIENT): void {
    this.logger.log(body, 'Registering');
    this.logger.warn({ deep: { list: [body] }, accountId: 'acc-1' }, 'Nested');
    this.logger.log(`OTP sent to ${body.mobile} for ${body.patientId}`);
  }

  @Post('fail/:id')
  fail(@Body() body: typeof PATIENT): never {
    throw Object.assign(new Error(`Key (mobile)=(${body.mobile}) already exists`), {
      patient: body,
    });
  }
}

describe('application logs', () => {
  let app: INestApplication;
  let output = '';

  beforeAll(async () => {
    const destination = { write: (line: string) => void (output += line) };
    const moduleRef = await Test.createTestingModule({
      imports: [LoggingModule.forRoot(destination)],
      controllers: [TestController],
    }).compile();
    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useLogger(app.get(PinoLogger));
    await app.init();
  });

  beforeEach(() => {
    output = '';
  });

  afterAll(async () => {
    await app.close();
  });

  function lines(): Record<string, unknown>[] {
    return output
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  function send(path: string) {
    return request(app.getHttpServer())
      .post(`${path}?mobile=query-value`)
      .set('Authorization', 'Bearer bearer-token-value')
      .send(PATIENT);
  }

  function expectNoSecrets(): void {
    for (const secret of SECRETS) expect(output).not.toContain(secret);
  }

  it('never contain personal or health data from a logged object or message', async () => {
    await send('/log').expect(201);

    expectNoSecrets();
    expect(lines()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ msg: 'Registering', fullName: REDACTED, otp: REDACTED }),
        expect.objectContaining({ msg: 'Nested', accountId: 'acc-1' }),
        expect.objectContaining({ msg: `OTP sent to ${REDACTED} for ${REDACTED}` }),
      ]),
    );
  });

  it('never contain personal data from an error, its stack or its extra fields', async () => {
    await send('/fail/MRN-100001').expect(500);

    expectNoSecrets();
    expect(output).toContain(`Key (mobile)=(${REDACTED}) already exists`);
  });

  it('record each request by ID, method, path and status only', async () => {
    const response = await send('/log').set('x-request-id', 'chosen-by-client').expect(201);
    const entry = lines().find((line) => line.msg === 'request completed');

    expect(entry).toMatchObject({ res: { statusCode: 201 } });
    expect(entry?.req).toEqual({
      id: response.headers['x-request-id'],
      method: 'POST',
      path: '/log',
    });
    expect(output).not.toContain('chosen-by-client');
  });
});
