import {
  apiErrorSchema,
  BLOOD_GROUPS,
  branchListSchema,
  consentListSchema,
  dataExportSchema,
  deletionSummarySchema,
  doctorProfileSchema,
  doctorSearchResultSchema,
  downloadLinkSchema,
  familyApprovalSchema,
  familyRequestSchema,
  familySchema,
  otpRequestedSchema,
  otpVerifiedSchema,
  policyVersionsSchema,
  profileSchema,
  registeredSchema,
  sessionTokensSchema,
  signedInSchema,
} from '@wellness/contracts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PHONE, TestApi } from './test-api.js';
import { BranchesModule } from '../branches/branches.module.js';
import { DoctorsModule } from '../doctors/doctors.module.js';
import { FamilyModule } from '../family/family.module.js';
import { PATIENT } from '../integrations/mock/fixtures/patients.js';
import { PharmacyPort } from '../integrations/ports/pharmacy.port.js';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { ProfileModule } from '../profile/profile.module.js';

const PERSON = { mobile: '+919333300001', dateOfBirth: '1990-01-15' };

/** The app checks every response against these schemas, so a mismatch would break released apps. */
describe('responses match the contracts shared with the app', () => {
  let api: TestApi;

  beforeAll(async () => {
    api = await TestApi.start([
      BranchesModule,
      DoctorsModule,
      ProfileModule,
      PrivacyModule,
      FamilyModule,
    ]);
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

  it('matches for the profile, a mobile change and an account deletion', async () => {
    // A patient the mock hospital knows, with an upcoming appointment.
    const { accessToken, profile: own } = await api.register({
      mobile: '+919000000001',
      dateOfBirth: '1986-03-14',
    });
    await api.app.get(PharmacyPort).placeOrder({
      patientId: PATIENT.lakshmi,
      branchId: 'BR-AMP',
      items: [{ medicineId: 'MED-001', quantity: 1, substituteAllowed: true }],
      fulfilment: 'pickup',
      prescriptionIds: [],
    });
    const profile = await api.call('get', 'profile', undefined, accessToken, own.id).expect(200);
    profileSchema.parse(profile.body);
    for (const bloodGroup of BLOOD_GROUPS) {
      const changed = await api
        .call('patch', 'profile', { bloodGroup }, accessToken, own.id)
        .expect(200);
      expect(profileSchema.parse(changed.body).bloodGroup).toBe(bloodGroup);
    }
    const body = { mobile: '+919333300002' };
    const sent = await api.call('post', 'account/mobile/request-code', body, accessToken);
    otpRequestedSchema.parse(sent.body);

    const summary = await api.call('get', 'account/deletion', undefined, accessToken).expect(200);
    const { upcomingAppointments, openOrders } = deletionSummarySchema.parse(summary.body);
    expect(upcomingAppointments).not.toEqual([]);
    expect(openOrders).not.toEqual([]);
  });

  it('matches for a doctor search, with and without results, and a doctor profile', async () => {
    const { accessToken } = await api.register({
      mobile: '+919333300009',
      dateOfBirth: '1990-01-15',
    });
    for (const text of ['Cardiology', 'zzz']) {
      const found = await api.call('post', 'doctors/search', { text }, accessToken).expect(200);
      const { doctors, suggestions } = doctorSearchResultSchema.parse(found.body);
      expect([doctors.length > 0, suggestions.length > 0]).toEqual([
        text !== 'zzz',
        text === 'zzz',
      ]);
    }
    const profile = await api.call('get', 'doctors/DR-004', undefined, accessToken).expect(200);
    expect(doctorProfileSchema.parse(profile.body).slots).not.toEqual([]);
  });

  it('matches for the consents and a data export', async () => {
    const { accessToken } = await api.register({
      mobile: '+919333300003',
      dateOfBirth: '1990-01-15',
    });
    const consents = await api.call('get', 'account/consents', undefined, accessToken).expect(200);
    expect(
      consentListSchema
        .parse(consents.body)
        .map(({ type }) => type)
        .sort(),
    ).toEqual(['PRIVACY_POLICY', 'TERMS_OF_USE']);

    const getExport = async () => {
      const { body } = await api.call('get', 'account/export', undefined, accessToken).expect(200);
      return dataExportSchema.parse(body).export;
    };
    await expect(getExport()).resolves.toBeNull();
    const requested = await api.call('post', 'account/export', {}, accessToken).expect(202);
    const { id } = dataExportSchema.parse(requested.body).export!;
    await vi.waitFor(async () => expect((await getExport())!.status).toBe('ready'), 20_000);
    const path = `account/export/${id}`;
    const sent = await api.call('post', `${path}/request-code`, {}, accessToken).expect(202);
    otpRequestedSchema.parse(sent.body);
    const code = { code: api.lastCode() };
    const link = await api.call('post', `${path}/download`, code, accessToken).expect(200);
    downloadLinkSchema.parse(link.body);
  });

  it('matches for the family members', async () => {
    const { accessToken } = await api.register({
      mobile: '+919333300004',
      dateOfBirth: '1990-01-15',
    });
    const getFamily = async () =>
      familySchema.parse((await api.call('get', 'family', undefined, accessToken)).body);
    const { guardianConsentVersion } = await getFamily();
    const child = {
      fullName: 'A Child',
      dateOfBirth: '2018-05-05',
      gender: 'female',
      relationship: 'child',
      mobile: '+919333300005',
      guardianConsentVersion,
    };
    const started = await api.call('post', 'family/requests', child, accessToken).expect(201);
    const { id } = familyRequestSchema.parse(started.body);
    for (const isLast of [false, true]) {
      const path = `family/requests/${id}`;
      const sent = await api.call('post', `${path}/send-code`, {}, accessToken).expect(202);
      otpRequestedSchema.parse(sent.body);
      const code = { code: api.lastCode() };
      const approved = await api.call('post', `${path}/approve`, code, accessToken).expect(200);
      expect(familyApprovalSchema.parse(approved.body).member !== null).toBe(isLast);
    }
    expect((await getFamily()).members).toHaveLength(1);
  });
});
