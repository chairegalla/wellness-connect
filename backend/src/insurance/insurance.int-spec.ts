import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import {
  claimListSchema,
  claimSchema,
  insurancePolicyListSchema,
  insurancePolicySchema,
  insurerListSchema,
} from '@wellness/contracts';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_MS, indianDate } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import { POLICY } from '../integrations/mock/fixtures/insurance.js';
import type { MockInsuranceAdapter } from '../integrations/mock/mock-insurance.adapter.js';
import type { MockPushAdapter } from '../integrations/mock/mock-push.adapter.js';
import { PortError, type DocumentFile } from '../integrations/ports/common.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import { InsurancePort, type Claim } from '../integrations/ports/insurance.port.js';
import { PushSender } from '../integrations/ports/push.port.js';
import { TestApi } from '../testing/test-api.js';
import { MAX_FILE_BYTES } from '../uploads/upload.js';
import { ClaimQueryService } from './claim-query.service.js';
import { InsuranceModule } from './insurance.module.js';
import { PolicyExpiryService } from './policy-expiry.service.js';
import { PolicySubmissionService } from './policy-submission.service.js';
import sharp from 'sharp';
import { MalwareScanner } from '../integrations/ports/malware-scanner.port.js';
import { INFECTED_PDF, JPEG, PDF, PHOTO_WITH_PLACE, PNG } from '../testing/test-files.js';
import { cleanPhoto } from '../uploads/clean-photo.js';

// In the mock hospital, both of them have claims.
const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const KAMALA = { mobile: '+919000000005', dateOfBirth: '1952-08-09' };
const MINUTE = 60_000;
const NUMBER = POLICY.raoFamily.policyNumber;
const CARD = { front: JPEG, back: PNG };

type Person = { accessToken: string; accountId: string; profileId: string };
type Fields = Record<string, string>;
type Files = Record<string, Buffer>;

describe('insurance', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let desk: MockInsuranceAdapter;
  let push: MockPushAdapter;
  let files: Map<string, DocumentFile>;
  let claims: Map<string, Claim>;
  let claimsAtStart: Map<string, Claim>;
  let submissions: PolicySubmissionService;
  let expiry: PolicyExpiryService;
  let queries: ClaimQueryService;
  let lakshmi: Person;
  let kamala: Person;

  beforeAll(async () => {
    api = await TestApi.start([InsuranceModule]);
    prisma = api.prisma;
    desk = api.app.get(InsurancePort);
    push = api.app.get(PushSender);
    files = (api.app.get(FileStorage) as unknown as { files: Map<string, DocumentFile> }).files;
    claims = (desk as unknown as { claims: Map<string, Claim> }).claims;
    claimsAtStart = structuredClone(claims);
    submissions = api.app.get(PolicySubmissionService);
    expiry = api.app.get(PolicyExpiryService);
    queries = api.app.get(ClaimQueryService);
  }, 180_000);

  beforeEach(async () => {
    await api.reset();
    push.sent.length = 0;
    desk.submissions.clear();
    desk.uploads.clear();
    files.clear();
    claims.clear();
    for (const [id, claim] of structuredClone(claimsAtStart)) claims.set(id, claim);
    lakshmi = await join(LAKSHMI);
    kamala = await join(KAMALA);
  });

  afterEach(() => vi.restoreAllMocks());
  afterAll(() => api?.stop());

  async function join(person: { mobile: string; dateOfBirth: string }): Promise<Person> {
    const { accessToken, accountId, profile } = await api.register(person);
    return { accessToken, accountId, profileId: profile.id };
  }

  const day = (offset: number) => indianDate(Date.now() + offset * DAY_MS);
  const fields = (changes: Fields = {}): Fields => ({
    id: randomUUID(),
    ...POLICY.raoFamily,
    holderName: 'Venkat Rao',
    validFrom: day(-100),
    validTo: day(200),
    ...changes,
  });

  const get = ({ accessToken, profileId }: Person, path: string) =>
    api.call('get', `insurance/${path}`, undefined, accessToken, profileId);

  function send(person: Person, method: 'post' | 'patch', path: string, data: Fields, sent: Files) {
    const { accessToken, profileId } = person;
    const call = api.call(method, `insurance/${path}`, undefined, accessToken, profileId);
    for (const [name, value] of Object.entries(data)) call.field(name, value);
    for (const [name, value] of Object.entries(sent)) {
      // What the phone says about a file does not count.
      call.attach(name, value, { filename: 'my diagnosis.png', contentType: 'image/png' });
    }
    return call;
  }

  async function addPolicy(changes: Fields = {}, person = lakshmi) {
    const response = await send(person, 'post', 'policies', fields(changes), CARD).expect(201);
    return insurancePolicySchema.parse(response.body);
  }
  const readPolicy = async (id: string) =>
    insurancePolicySchema.parse((await get(lakshmi, `policies/${id}`).expect(200)).body);
  const auditOf = (action: string) =>
    prisma.auditLog.findMany({
      where: { action, profileId: lakshmi.profileId },
      orderBy: { id: 'asc' },
    });
  const inbox = () => prisma.notification.findMany({ orderBy: { createdAt: 'asc' } });
  const nameOf = async ({ profileId }: Person) =>
    (await prisma.profile.findUniqueOrThrow({ where: { id: profileId } })).fullName;
  const addPhone = ({ accountId }: Person, token: string) =>
    prisma.deviceToken.create({ data: { accountId, deviceId: token, token, platform: 'ANDROID' } });

  describe('adding a policy', () => {
    it('offers the insurers by name, with those that are not empanelled', async () => {
      const response = await get(lakshmi, 'insurers').expect(200);

      const insurers = insurerListSchema.parse(response.body);
      expect(insurers.map(({ name }) => name)).toEqual(insurers.map(({ name }) => name).sort());
      expect(insurers.filter(({ cashlessBranchIds }) => cashlessBranchIds.length === 0)).toEqual([
        expect.objectContaining({ insurerId: 'INS-06' }),
      ]);
    });

    it('saves it to the profile as pending, and sends it with the card to be verified', async () => {
      const policy = await addPolicy();

      expect(policy).toEqual({
        id: policy.id,
        insurer: { insurerId: 'INS-01', name: 'Suraksha General Insurance' },
        policyNumberEnding: '5821',
        holderName: 'Venkat Rao',
        validFrom: day(-100),
        validTo: day(200),
        status: 'pending',
        rejectionReason: null,
        cashlessAvailable: true,
        cashlessBranches: expect.arrayContaining([
          expect.objectContaining({ branchId: 'BR-AMP', name: 'Wellness Hospitals - Ameerpet' }),
        ]),
        coverage: null,
      });
      await submissions.sendNew();

      const { hisPatientId } = await prisma.profile.findUniqueOrThrow({
        where: { id: lakshmi.profileId },
      });
      expect(desk.submissions.get(policy.id)).toEqual({
        reference: policy.id,
        patientId: hisPatientId,
        ...POLICY.raoFamily,
        holderName: 'Venkat Rao',
        validFrom: day(-100),
        validTo: day(200),
        cardFront: {
          fileName: 'card-front.jpg',
          contentType: 'image/jpeg',
          data: await cleanPhoto(JPEG, 'image/jpeg'),
        },
        cardBack: {
          fileName: 'card-back.png',
          contentType: 'image/png',
          data: await cleanPhoto(PNG, 'image/png'),
        },
      });
      await expect(auditOf('policy.added')).resolves.toMatchObject([
        { actorId: lakshmi.accountId, entityType: 'policy', entityId: policy.id, metadata: null },
      ]);
    });

    it('never shows, stores or logs the full policy number', async () => {
      const logged: unknown[] = [];
      for (const level of ['log', 'warn', 'error'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation((...args) => void logged.push(args));
      }
      const { id } = await addPolicy();
      vi.spyOn(desk, 'submitPolicy').mockRejectedValueOnce(new PortError('UNAVAILABLE', 'Down'));
      await expect(submissions.sendNew()).rejects.toThrow();
      await submissions.sendNew();

      const answers = [
        (await get(lakshmi, 'policies').expect(200)).body,
        (await get(lakshmi, `policies/${id}`).expect(200)).body,
        (await get(lakshmi, 'claims').expect(200)).body,
        (await get(lakshmi, 'claims/CLM-4002').expect(200)).body,
      ];
      const stored = [
        await prisma.insurancePolicy.findMany(),
        await prisma.$queryRaw`SELECT "action", "entity_id", "metadata"::text FROM "audit_log"`,
      ];
      expect(JSON.stringify(logged)).toContain(id);
      for (const texts of [answers, stored, logged]) {
        expect(JSON.stringify(texts)).not.toContain(NUMBER);
        expect(JSON.stringify(texts)).not.toContain('0045821');
      }
    });

    it('saves one whose insurer is not empanelled, and says that there is no cashless', async () => {
      const policy = await addPolicy({ insurerId: 'INS-06', policyNumber: 'BMI/2026/77' });

      expect(policy).toMatchObject({
        insurer: { insurerId: 'INS-06', name: 'Bharosa Mutual Insurance' },
        status: 'pending',
        cashlessAvailable: false,
        cashlessBranches: [],
      });
      const list = insurancePolicyListSchema.parse((await get(lakshmi, 'policies')).body);
      expect(list).toEqual([policy]);
      // Reimbursement is still possible, so the desk checks this one too.
      await submissions.sendNew();
      expect(desk.submissions.has(policy.id)).toBe(true);
    });

    it('names the branches with cashless treatment when it is not all of them', async () => {
      const { cashlessAvailable, cashlessBranches } = await addPolicy({ insurerId: 'INS-02' });

      expect(cashlessAvailable).toBe(true);
      expect(cashlessBranches.map(({ branchId }) => branchId)).toHaveLength(2);
    });

    it('adds it once, however often it is sent', async () => {
      const policy = fields();
      const tries = await Promise.all(
        [1, 2, 3].map(() => send(lakshmi, 'post', 'policies', policy, CARD)),
      );
      await send(lakshmi, 'post', 'policies', policy, CARD).expect(201);

      expect(tries.map(({ status }) => status)).toEqual([201, 201, 201]);
      await expect(prisma.insurancePolicy.count()).resolves.toBe(1);
      await expect(auditOf('policy.added')).resolves.toHaveLength(1);
      expect(files.size).toBe(2);

      const { body } = await send(kamala, 'post', 'policies', policy, CARD).expect(409);
      expect(body.code).toBe('POLICY_ID_USED');
      expect(files.size).toBe(2);
    });

    it.each([
      ['no number', { policyNumber: '' }, 'policyNumber'],
      ['a number with other signs', { policyNumber: 'ABC<1234>' }, 'policyNumber'],
      ['an end before the start', { validFrom: '2031-01-01', validTo: '2030-12-31' }, 'validTo'],
      ['an end in the past', { validFrom: '2020-01-01', validTo: '2020-12-31' }, 'validTo'],
      ['an unknown field', { status: 'verified' }, 'status'],
    ])('refuses %s', async (_name, changes, field) => {
      const body = fields(changes as unknown as Fields);

      const response = await send(lakshmi, 'post', 'policies', body, CARD).expect(400);

      expect(response.body).toMatchObject({ code: 'INVALID_REQUEST', fields: [field] });
      expect(files.size).toBe(0);
    });

    it('refuses an insurer that is not on the list', async () => {
      const body = fields({ insurerId: 'INS-99' });
      const response = await send(lakshmi, 'post', 'policies', body, CARD).expect(400);
      expect(response.body.code).toBe('INSURER_NOT_FOUND');
      expect(files.size).toBe(0);
    });

    it('needs both sides of the card, as JPEG, PNG or PDF of at most 10 MB', async () => {
      const post = (sent: Files) => send(lakshmi, 'post', 'policies', fields(), sent);
      const sized = (bytes: number) => Buffer.concat([PDF], bytes);

      const missing = await post({ front: JPEG }).expect(400);
      expect(missing.body).toMatchObject({ code: 'INVALID_REQUEST', fields: ['back'] });
      // It says that it is a PNG, but it is not.
      const disguised = await post({ front: JPEG, back: Buffer.from('<html>') }).expect(415);
      expect(disguised.body).toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED', fields: ['back'] });
      const large = await post({ front: JPEG, back: sized(MAX_FILE_BYTES + 1) }).expect(413);
      expect(large.body.code).toBe('FILE_TOO_LARGE');
      const extra = await post({ ...CARD, selfie: JPEG }).expect(400);
      expect(extra.body.code).toBe('INVALID_REQUEST');
      expect(files.size).toBe(0);
      await expect(prisma.insurancePolicy.count()).resolves.toBe(0);

      await post({ front: JPEG, back: sized(MAX_FILE_BYTES) }).expect(201);
    });

    it('keeps a harmful file away from everyone and asks for another one', async () => {
      const post = (sent: Files) => send(lakshmi, 'post', 'policies', fields(), sent);

      const { body } = await post({ front: JPEG, back: INFECTED_PDF }).expect(422);

      expect(body).toMatchObject({ code: 'FILE_NOT_SAFE', fields: ['back'] });
      await expect(prisma.insurancePolicy.count()).resolves.toBe(0);
      const [entry] = await auditOf('upload.malware_found');
      expect(entry).toMatchObject({
        actorId: lakshmi.accountId,
        outcome: 'DENIED',
        metadata: { threat: 'Eicar-Test', contentType: 'application/pdf' },
      });
      expect([...files.keys()]).toEqual([`quarantine/${entry!.entityId}`]);
      await post(CARD).expect(201);
    });

    it('takes no file while it cannot be scanned', async () => {
      const scanner = api.app.get(MalwareScanner);
      vi.spyOn(scanner, 'scan').mockRejectedValueOnce(new PortError('UNAVAILABLE', 'Down'));

      await send(lakshmi, 'post', 'policies', fields(), CARD).expect(503);

      expect(files.size).toBe(0);
    });

    it('stores a photo without the place where it was taken', async () => {
      const photos = { front: PHOTO_WITH_PLACE, back: PNG };
      await send(lakshmi, 'post', 'policies', fields(), photos).expect(201);

      expect(files.size).toBe(2);
      for (const { data } of files.values()) {
        expect((await sharp(data).metadata()).exif).toBeUndefined();
      }
    });

    it('leaves no card behind when the policy cannot be saved', async () => {
      vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('Connection lost'));
      await send(lakshmi, 'post', 'policies', fields(), CARD).expect(500);
      expect(files.size).toBe(0);
    });
  });

  describe('the status of a policy', () => {
    it('is verified once the desk says so, with the coverage it recorded', async () => {
      const { id } = await addPolicy();
      await submissions.sendNew();

      const policy = await readPolicy(id);

      expect(policy).toMatchObject({
        status: 'verified',
        // The desk knows the dates better.
        validFrom: day(-200),
        validTo: day(165),
        coverage: {
          sumInsuredPaise: 50_000_000,
          availablePaise: 41_250_000,
          coPayPercent: 10,
          roomRentLimitPaise: 500_000,
        },
      });
      expect(Date.parse(policy.coverage!.updatedAt)).toBeLessThan(Date.now());
      await expect(auditOf('policy.viewed')).resolves.toMatchObject([{ entityId: id }]);
    });

    it('leaves open what the desk does not know about the coverage', async () => {
      const coverage = {
        sumInsuredPaise: 100,
        validFrom: day(-1),
        validTo: day(1),
        updatedAt: new Date().toISOString(),
      };
      vi.spyOn(desk, 'verifyPolicy').mockResolvedValue({ status: 'verified', coverage });
      const { id } = await addPolicy();
      await submissions.sendNew();

      expect((await readPolicy(id)).coverage).toEqual({
        sumInsuredPaise: 100,
        availablePaise: null,
        coPayPercent: null,
        roomRentLimitPaise: null,
        updatedAt: coverage.updatedAt,
      });
    });

    it('is rejected with the reason', async () => {
      const { id } = await addPolicy(POLICY.lapsed);
      await submissions.sendNew();

      await expect(readPolicy(id)).resolves.toMatchObject({
        status: 'rejected',
        rejectionReason: expect.stringContaining('lapsed'),
        coverage: null,
      });
    });

    it('stays pending while the desk cannot be reached, without holding up others', async () => {
      const [first, second] = [await addPolicy(), await addPolicy(POLICY.stateScheme)];
      const down = new PortError('UNAVAILABLE', 'Down');
      vi.spyOn(desk, 'submitPolicy').mockRejectedValueOnce(down);

      await expect(submissions.sendNew()).rejects.toThrow('1 policies');

      expect((await readPolicy(first.id)).status).toBe('pending');
      expect((await readPolicy(second.id)).status).toBe('verified');
      await submissions.sendNew();
      expect((await readPolicy(first.id)).status).toBe('verified');
    });

    it('is not guessed when the desk does not answer', async () => {
      const { id } = await addPolicy();
      await submissions.sendNew();
      vi.spyOn(desk, 'verifyPolicy').mockRejectedValueOnce(new PortError('UNAVAILABLE', 'Down'));
      const { body } = await get(lakshmi, `policies/${id}`).expect(503);
      expect(body.code).toBe('HOSPITAL_UNAVAILABLE');
    });
  });

  describe('a policy that has ended', () => {
    const end = (id: string, offset = -1) =>
      prisma.insurancePolicy.update({
        where: { id },
        data: { validFrom: new Date(day(-400)), validTo: new Date(day(offset)) },
      });
    /** Lets the links look older than the end of the policy. */
    const joinedLongAgo = () =>
      prisma.profileLink.updateMany({ data: { createdAt: new Date(Date.now() - 30 * DAY_MS) } });

    it('shows as expired, and every linked account is asked once to update it', async () => {
      await joinedLongAgo();
      await prisma.profileLink.create({
        data: {
          accountId: kamala.accountId,
          profileId: lakshmi.profileId,
          relationship: 'OTHER',
          createdAt: new Date(Date.now() - 30 * DAY_MS),
        },
      });
      await addPhone(lakshmi, 'phone-1');
      const { id } = await addPolicy({ policyNumber: 'SGI-OLD-9999' });
      await submissions.sendNew();
      // The last day still counts.
      await end(id, 0);
      await expiry.notifyExpired();
      expect((await readPolicy(id)).status).toBe('pending');
      await expect(inbox()).resolves.toEqual([]);
      await end(id);

      await Promise.all([expiry.notifyExpired(), expiry.notifyExpired()]);
      await expiry.notifyExpired();

      expect(await readPolicy(id)).toMatchObject({ status: 'expired', coverage: null });
      const message = {
        title: 'Insurance policy expired',
        body: `${await nameOf(lakshmi)} · Open the app to update it`,
      };
      const deepLink = `/policy?id=${id}`;
      expect(push.sent).toEqual([
        { ...message, deviceToken: 'phone-1', data: { deepLink, profileId: lakshmi.profileId } },
      ]);
      const entries = await inbox();
      expect(entries).toHaveLength(2);
      expect(entries).toEqual(
        expect.arrayContaining(
          [lakshmi, kamala].map(({ accountId }) =>
            expect.objectContaining({ ...message, deepLink, category: 'INSURANCE', accountId }),
          ),
        ),
      );
    });

    it('is pending again once the patient has given the new dates', async () => {
      const { id } = await addPolicy();
      await submissions.sendNew();
      await end(id);
      await expiry.notifyExpired();
      vi.spyOn(desk, 'verifyPolicy').mockResolvedValue({ status: 'pending' });
      const patch = (changes: Fields) => send(lakshmi, 'patch', `policies/${id}`, changes, {});

      const { body } = await patch({ holderName: 'V. Rao' }).expect(400);
      expect(body).toMatchObject({ code: 'INVALID_REQUEST', fields: ['validTo'] });
      const renewed = { validFrom: day(0), validTo: day(364) };
      const response = await patch(renewed).expect(200);

      expect(insurancePolicySchema.parse(response.body)).toMatchObject({
        status: 'pending',
        ...renewed,
      });
      await submissions.sendNew();
      expect(desk.submissions.get(id)).toMatchObject(renewed);
    });

    it('is not called expired when the desk knows that it was renewed', async () => {
      await joinedLongAgo();
      const { id } = await addPolicy();
      await submissions.sendNew();
      await end(id);

      await expiry.notifyExpired();

      await expect(readPolicy(id)).resolves.toMatchObject({
        status: 'verified',
        validTo: day(165),
      });
      await expect(inbox()).resolves.toEqual([]);
    });
  });

  describe('changing a policy', () => {
    it('replaces only what was sent, and has it verified again', async () => {
      const { id } = await addPolicy();
      await submissions.sendNew();
      const before = await prisma.insurancePolicy.findUniqueOrThrow({ where: { id } });

      const changes = { policyNumber: 'SGI-HLT-1112223' };
      const response = await send(lakshmi, 'patch', `policies/${id}`, changes, { front: PDF });

      expect(insurancePolicySchema.parse(response.body)).toMatchObject({
        status: 'pending',
        policyNumberEnding: '2223',
        holderName: 'Venkat Rao',
      });
      expect(files.size).toBe(2);
      expect(files.has(before.cardFrontKey)).toBe(false);
      await submissions.sendNew();
      expect(desk.submissions.get(id)).toMatchObject({
        ...changes,
        holderName: 'Venkat Rao',
        cardFront: { fileName: 'card-front.pdf', contentType: 'application/pdf', data: PDF },
        cardBack: { data: await cleanPhoto(PNG, 'image/png') },
      });
      await expect(auditOf('policy.updated')).resolves.toMatchObject([{ entityId: id }]);
    });

    it('is not lost when it happens while the earlier details are being sent', async () => {
      const { id } = await addPolicy();
      const submit = desk.submitPolicy.bind(desk);
      vi.spyOn(desk, 'submitPolicy').mockImplementationOnce(async (submission) => {
        await submit(submission);
        await send(lakshmi, 'patch', `policies/${id}`, { holderName: 'V. Rao' }, {}).expect(200);
      });

      await submissions.sendNew();
      expect((await readPolicy(id)).status).toBe('pending');
      await submissions.sendNew();

      expect(desk.submissions.get(id)!.holderName).toBe('V. Rao');
      expect((await readPolicy(id)).status).toBe('verified');
    });
  });

  it('looks for the policy or claim of someone else as if it did not exist', async () => {
    const { id } = await addPolicy();
    const document = { id: randomUUID(), documentType: 'Bill' };
    const answers = async (policyId: string, claimId: string) => [
      (await get(kamala, `policies/${policyId}`).expect(404)).body,
      (await send(kamala, 'patch', `policies/${policyId}`, {}, CARD).expect(404)).body,
      (await get(kamala, `claims/${claimId}`).expect(404)).body,
      (
        await send(kamala, 'post', `claims/${claimId}/documents`, document, { file: PDF }).expect(
          404,
        )
      ).body,
    ];

    const theirs = await answers(id, 'CLM-4002');

    expect(theirs).toEqual(await answers(randomUUID(), 'NONE'));
    expect(desk.uploads.size).toBe(0);
    expect(files.size).toBe(2);
    expect((await get(kamala, 'policies').expect(200)).body).toEqual([]);
  });

  it.each(['insurers', 'policies', 'claims'])(
    '%s need a sign-in and a linked profile',
    async (path) => {
      await api.call('get', `insurance/${path}`).expect(401);
      await get({ ...kamala, profileId: lakshmi.profileId }, path).expect(403);
    },
  );

  describe('claims and pre-authorizations', () => {
    it('are listed with their type and status, the last changed first', async () => {
      const response = await get(lakshmi, 'claims').expect(200);

      const list = claimListSchema.parse(response.body);
      expect(list.map(({ claimId, type, status }) => [claimId, type, status])).toEqual([
        ['CLM-4002', 'reimbursement', 'query-raised'],
        ['CLM-4003', 'cashless', 'settled'],
      ]);
      expect(list[0]).toMatchObject({
        kind: 'claim',
        insurer: { insurerId: 'INS-01' },
        policyNumberEnding: '5821',
        branch: { branchId: 'BR-AMP' },
        approvedPaise: null,
        canUpload: true,
      });
      expect(list[1]!.canUpload).toBe(false);
      await expect(auditOf('claim.listed')).resolves.toHaveLength(1);
      const [preAuthorization] = claimListSchema.parse((await get(kamala, 'claims')).body);
      expect(preAuthorization).toMatchObject({
        kind: 'pre-authorization',
        type: 'cashless',
        status: 'partially-approved',
        approvedPaise: 1_500_000,
      });
    });

    it('show what the insurer asks and which documents it wants', async () => {
      const response = await get(lakshmi, 'claims/CLM-4002').expect(200);

      expect(claimSchema.parse(response.body)).toMatchObject({
        status: 'query-raised',
        query: {
          message: 'Please upload the discharge summary and the itemised pharmacy bills.',
          requestedDocuments: ['Discharge summary', 'Itemised pharmacy bills'],
        },
        documents: [],
      });
      expect(response.headers['cache-control']).toBe('no-store');
      await expect(auditOf('claim.viewed')).resolves.toMatchObject([{ entityId: 'CLM-4002' }]);
    });
  });

  describe('uploading a document', () => {
    const upload = (claimId = 'CLM-4002', file = PDF, id: string = randomUUID()) => {
      const data = { id, documentType: 'Discharge summary' };
      return send(lakshmi, 'post', `claims/${claimId}/documents`, data, { file });
    };

    it('attaches it to the claim and tells the insurance desk', async () => {
      const response = await upload().expect(201);

      const { documents } = claimSchema.parse(response.body);
      expect(documents).toMatchObject([{ documentType: 'Discharge summary' }]);
      const [received, ...others] = [...desk.uploads.values()];
      expect(others).toEqual([]);
      // Named by us: the name on the phone can say something private.
      expect(received).toMatchObject({
        claimId: 'CLM-4002',
        documentType: 'Discharge summary',
        file: {
          fileName: `claim-document-${day(0)}.pdf`,
          contentType: 'application/pdf',
          data: PDF,
        },
      });
      await expect(auditOf('claim_document.uploaded')).resolves.toMatchObject([
        { entityId: 'CLM-4002', metadata: { documentId: documents[0]!.documentId } },
      ]);
    });

    it('attaches it once when it is sent again', async () => {
      const id = randomUUID();
      await upload('CLM-4002', PDF, id).expect(201);
      const response = await upload('CLM-4002', PDF, id).expect(201);
      expect(claimSchema.parse(response.body).documents).toHaveLength(1);
    });

    it('is refused for a claim that is decided, and for other kinds of files', async () => {
      const closed = await upload('CLM-4003').expect(409);
      expect(closed.body.code).toBe('CLAIM_CLOSED');
      const wrong = await upload('CLM-4002', Buffer.from('MZ program')).expect(415);
      expect(wrong.body).toMatchObject({ code: 'FILE_TYPE_NOT_ALLOWED', fields: ['file'] });
      const large = await upload('CLM-4002', Buffer.concat([PDF], MAX_FILE_BYTES + 1)).expect(413);
      expect(large.body.code).toBe('FILE_TOO_LARGE');
      expect(desk.uploads.size).toBe(0);
      await expect(auditOf('claim_document.uploaded')).resolves.toEqual([]);
    });

    it('can be tried again when the desk could not be reached', async () => {
      vi.spyOn(desk, 'uploadClaimDocument').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'Down'),
      );
      await upload().expect(503);
      await upload().expect(201);
    });
  });

  describe('the news that an insurer has a question', () => {
    const SECRET = 'Why was chemotherapy needed?';

    function raiseQuery(raisedAt = new Date()): void {
      const time = raisedAt.toISOString();
      claims.set('CLM-4003', {
        ...claims.get('CLM-4003')!,
        status: 'query-raised',
        query: { message: SECRET, requestedDocuments: [], raisedAt: time },
        updatedAt: time,
      });
    }

    it('goes to every linked account once, without the question', async () => {
      await prisma.profileLink.create({
        data: { accountId: kamala.accountId, profileId: lakshmi.profileId, relationship: 'OTHER' },
      });
      await addPhone(lakshmi, 'phone-1');
      raiseQuery();

      await Promise.all([queries.announceNew(), queries.announceNew()]);
      await queries.announceNew();

      const message = {
        title: 'Your insurer has a question',
        body: `${await nameOf(lakshmi)} · Open the app to read and answer it`,
      };
      const deepLink = '/claim?id=CLM-4003';
      // The whole payload: there is nothing in it but this.
      expect(push.sent).toEqual([
        { ...message, deviceToken: 'phone-1', data: { deepLink, profileId: lakshmi.profileId } },
      ]);
      const entries = await inbox();
      expect(entries.map(({ accountId }) => accountId).sort()).toEqual(
        [lakshmi.accountId, kamala.accountId].sort(),
      );
      expect(entries[0]).toMatchObject({ ...message, deepLink, category: 'INSURANCE' });
      const claim = claimSchema.parse((await get(lakshmi, 'claims/CLM-4003').expect(200)).body);
      expect(claim.query!.message).toBe(SECRET);
    });

    it('comes again for the next question about the same claim', async () => {
      raiseQuery();
      await queries.announceNew();
      raiseQuery(new Date(Date.now() + 1_000));
      await queries.announceNew();
      await expect(inbox()).resolves.toHaveLength(2);
    });

    it('does not come for other changes, or for a question from before the patient joined', async () => {
      claims.set('CLM-4003', {
        ...claims.get('CLM-4003')!,
        updatedAt: new Date().toISOString(),
      });
      await queries.announceNew();
      raiseQuery(new Date(Date.now() - 5 * MINUTE));
      await queries.announceNew();
      await expect(inbox()).resolves.toEqual([]);
    });

    it('is tried again when it could not be saved', async () => {
      raiseQuery();
      vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('Connection lost'));
      await expect(queries.announceNew()).rejects.toThrow('1 claim queries');
      await queries.announceNew();
      await expect(inbox()).resolves.toHaveLength(1);
    });
  });
});
