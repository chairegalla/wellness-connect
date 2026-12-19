import {
  apiErrorSchema,
  branchListSchema,
  otpRequestedSchema,
  otpVerifiedSchema,
  policyVersionsSchema,
  registeredSchema,
  sessionTokensSchema,
  signedInSchema,
} from '@wellness/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PHONE, TestApi } from './test-api.js';
import { BranchesModule } from '../branches/branches.module.js';

const PERSON = { mobile: '+919333300001', dateOfBirth: '1990-01-15' };

/** The app checks every response against these schemas, so a mismatch would break released apps. */
describe('responses match the contracts shared with the app', () => {
  let api: TestApi;

  beforeAll(async () => {
    api = await TestApi.start([BranchesModule]);
  }, 180_000);

  afterAll(() => api?.stop());

  it('lists the branches without signing in', async () => {
    const { body } = await api.call('get', 'branches').expect(200);

    expect(branchListSchema.parse(body)).toHaveLength(7);
  });

  it('matches for codes, registration, sign-in, refresh and errors', async () => {
    const { mobile } = PERSON;
    const policies = await api.call('get', 'auth/policies').expect(200);
    policyVersionsSchema.parse(policies.body);
    const sent = await api.call('post', 'auth/otp/request', { mobile, purpose: 'sign-in' });
    otpRequestedSchema.parse(sent.body);
    const code = api.lastCode() === '000000' ? '111111' : '000000';
    const wrong = await api.call('post', 'auth/otp/verify', { mobile, purpose: 'sign-in', code });
    expect(apiErrorSchema.parse(wrong.body)).toEqual({
      code: 'OTP_INCORRECT',
      attemptsRemaining: 4,
    });
    const right = { mobile, purpose: 'sign-in', code: api.lastCode() };
    const verified = await api.call('post', 'auth/otp/verify', right).expect(200);
    otpVerifiedSchema.parse(verified.body);

    const registered = registeredSchema.parse(await api.register(PERSON));
    const verificationToken = await api.verifyMobile(mobile);
    const signedIn = await api.call('post', 'auth/sign-in', { verificationToken, device: PHONE });
    signedInSchema.parse(signedIn.body);
    expect(signedIn.body.accountId).toBe(registered.accountId);
    const { refreshToken } = signedIn.body;
    sessionTokensSchema.parse((await api.call('post', 'auth/refresh', { refreshToken })).body);
  });
});
