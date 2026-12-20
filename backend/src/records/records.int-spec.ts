import { getQueueToken } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import {
  prescriptionListSchema,
  prescriptionSchema,
  reportListSchema,
  reportSchema,
  visitListSchema,
  visitSchema,
} from '@wellness/contracts';
import type { Queue } from 'bullmq';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { indianDate } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { MockPushAdapter } from '../integrations/mock/mock-push.adapter.js';
import { BillingPort, type Bill } from '../integrations/ports/billing.port.js';
import { PortError } from '../integrations/ports/common.js';
import { PushSender } from '../integrations/ports/push.port.js';
import { RecordsPort, type LabReport } from '../integrations/ports/records.port.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { pdfText } from '../testing/pdf-text.js';
import { TestApi } from '../testing/test-api.js';
import { RecordsModule } from './records.module.js';
import { ReportAnnouncementService } from './report-announcement.service.js';
import { REPORT_QUEUE } from './report.processor.js';
import { BulkAccessService, MAX_RECORDS_PER_HOUR } from './bulk-access.service.js';
import { RedisService } from '../redis/redis.service.js';

// In the mock hospital, both of them have records.
const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const KAMALA = { mobile: '+919000000005', dateOfBirth: '1952-08-09' };
const MINUTE = 60_000;
const KINDS = ['report', 'prescription', 'visit', 'discharge_summary', 'claim_pack'];
/** The result of every report that the tests add. It may never show up where it does not belong. */
const SECRET = 'Malignant-7731';

type Person = { accessToken: string; accountId: string; profileId: string; patientId: string };

describe('medical records', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let records: RecordsPort;
  let push: MockPushAdapter;
  let announcements: ReportAnnouncementService;
  let lakshmi: Person;
  let kamala: Person;
  let added: string[];

  beforeAll(async () => {
    api = await TestApi.start([RecordsModule]);
    prisma = api.prisma;
    records = api.app.get(RecordsPort);
    push = api.app.get(PushSender);
    announcements = api.app.get(ReportAnnouncementService);
  }, 180_000);

  beforeEach(async () => {
    await api.reset();
    await prisma.syncPosition.deleteMany();
    push.sent.length = 0;
    lakshmi = await join(LAKSHMI);
    kamala = await join(KAMALA);
    added = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const id of added) hospitalReports().delete(id);
  });
  afterAll(() => api?.stop());

  async function join(person: { mobile: string; dateOfBirth: string }): Promise<Person> {
    const { accessToken, accountId, profile } = await api.register(person);
    const { hisPatientId } = await prisma.profile.findUniqueOrThrow({ where: { id: profile.id } });
    return { accessToken, accountId, profileId: profile.id, patientId: hisPatientId };
  }

  const hospitalReports = () => (records as unknown as { reports: Map<string, LabReport> }).reports;

  /** A report of Lakshmi that became final just now, in the mock hospital. */
  function putReport(changes: Partial<LabReport> = {}): LabReport {
    const now = new Date().toISOString();
    const report: LabReport = {
      reportId: 'RPT-T1',
      patientId: lakshmi.patientId,
      branchId: 'BR-AMP',
      title: 'Vitamin D',
      category: 'biochemistry',
      orderedByDoctorId: 'DR-001',
      collectedAt: now,
      reportedAt: now,
      changedAt: now,
      status: 'final',
      releasedToPatient: true,
      results: [{ name: 'Level', value: SECRET, flag: 'low' }],
      ...changes,
    };
    hospitalReports().set(report.reportId, report);
    added.push(report.reportId);
    return report;
  }

  const get = ({ accessToken, profileId }: Person, path: string) =>
    api.call('get', path, undefined, accessToken, profileId);
  const pdf = (person: Person, path: string) =>
    get(person, path)
      .buffer()
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      });
  const auditOf = (action: string) =>
    prisma.auditLog.findMany({
      where: { action, profileId: lakshmi.profileId },
      orderBy: { id: 'asc' },
    });

  describe('lab reports', () => {
    it('are listed newest first, with their status and no results', async () => {
      const { body } = await get(lakshmi, 'reports').expect(200);

      const reports = reportListSchema.parse(body);
      expect(reports.map(({ reportId, status }) => [reportId, status])).toEqual([
        ['RPT-1004', 'pending'],
        ['RPT-1005', 'awaiting-review'],
        ['RPT-1003', 'final'],
        ['RPT-1002', 'final'],
        ['RPT-1001', 'final'],
      ]);
      expect(reports[2]).toMatchObject({
        title: 'HbA1c',
        doctor: { doctorId: 'DR-022' },
        branch: { branchId: 'BR-AMP', name: 'Wellness Hospitals - Ameerpet' },
        canDownload: true,
        needsUnlock: false,
      });
      expect(JSON.stringify(body)).not.toMatch(/results|category|6\.9/);
      await expect(auditOf('report.listed')).resolves.toHaveLength(1);
    });

    it('show results with ranges and flags once final, and the view is audited', async () => {
      const response = await get(lakshmi, 'reports/RPT-1002').expect(200);

      const { results } = reportSchema.parse(response.body);
      expect(results.map(({ flag }) => flag)).toEqual(['high', 'high', 'normal', 'high']);
      expect(results[0]).toEqual({
        name: 'Total cholesterol',
        value: '232',
        unit: 'mg/dL',
        referenceRange: '< 200',
        flag: 'high',
      });
      expect(response.headers['cache-control']).toBe('no-store');
      const [entry, ...others] = await auditOf('report.viewed');
      expect(others).toEqual([]);
      expect(entry).toMatchObject({
        actorId: lakshmi.accountId,
        entityType: 'report',
        entityId: 'RPT-1002',
        metadata: null,
      });
    });

    it('say when a pending one is expected, and have no document yet', async () => {
      const report = reportSchema.parse((await get(lakshmi, 'reports/RPT-1004').expect(200)).body);

      expect(report).toMatchObject({ status: 'pending', results: [], canDownload: false });
      expect(Date.parse(report.expectedAt!)).toBeGreaterThan(Date.now());
      const { body } = await get(lakshmi, 'reports/RPT-1004/pdf').expect(409);
      expect(body.code).toBe('DOCUMENT_NOT_READY');
      await expect(auditOf('report.downloaded')).resolves.toEqual([]);
    });

    it('show the results that are there of a partial one', async () => {
      putReport({ status: 'partial', reportedAt: undefined });

      const report = reportSchema.parse((await get(lakshmi, 'reports/RPT-T1').expect(200)).body);

      expect(report).toMatchObject({ status: 'partial', canDownload: false });
      expect(report.results).toHaveLength(1);
      await get(lakshmi, 'reports/RPT-T1/pdf').expect(409);
    });

    it('are not shown when the view cannot be audited', async () => {
      const create = vi.spyOn(prisma.auditLog, 'create');
      create.mockRejectedValueOnce(new Error('Database is full'));
      const { body } = await get(lakshmi, 'reports/RPT-1002').expect(500);
      expect(JSON.stringify(body)).not.toContain('232');
    });
  });

  describe('very many records opened by one account', () => {
    const alerts = () => prisma.auditLog.count({ where: { action: 'record.bulk_access' } });
    let before: number;
    beforeEach(async () => {
      before = await alerts();
    });

    it('raise one alert, and nobody is locked out', async () => {
      const opened = api.app.get(BulkAccessService);
      const open = (id: number) => opened.count(lakshmi.accountId, 'visit', String(id));
      for (let id = 0; id < MAX_RECORDS_PER_HOUR; id += 1) await open(id);
      // The same one again is nothing new.
      await open(0);
      await expect(alerts()).resolves.toBe(before);

      await get(lakshmi, 'reports/RPT-1003').expect(200);
      await expect(alerts()).resolves.toBe(before + 1);

      await open(-1);
      await expect(alerts()).resolves.toBe(before + 1);
    });

    it('are not counted while Redis is down, and the record still opens', async () => {
      vi.spyOn(api.app.get(RedisService), 'eval').mockRejectedValueOnce(new Error('Down'));

      await get(lakshmi, 'reports/RPT-1003').expect(200);
    });
  });

  describe('documents', () => {
    it.each([
      ['reports/RPT-1003/pdf', 'report.downloaded', 'RPT-1003', 'HbA1c'],
      ['prescriptions/RX-5001/pdf', 'prescription.downloaded', 'RX-5001', 'Metformin'],
      ['visits/ADM-7000/discharge-summary', 'discharge_summary.downloaded', 'ADM-7000', 'dengue'],
    ])('%s is a PDF that is never cached, and is audited', async (path, action, id, text) => {
      const { body, headers } = await pdf(lakshmi, path).expect(200);

      expect(body.toString('latin1')).toMatch(/^%PDF-/);
      expect(body.toString('latin1')).toContain(text);
      expect(headers).toMatchObject({
        'content-type': 'application/pdf',
        'cache-control': 'no-store',
        'content-length': String(body.length),
      });
      expect(headers['content-disposition']).toMatch(
        /^attachment; filename="(report|prescription|discharge-summary)-\d{4}-\d\d-\d\d\.pdf"$/,
      );
      const entries = await auditOf(action);
      expect(entries).toMatchObject([{ actorId: lakshmi.accountId, entityId: id, metadata: null }]);
    });

    it('say so when the hospital has none, and fail when it sends something else', async () => {
      vi.spyOn(records, 'getReportPdf')
        .mockRejectedValueOnce(new PortError('NOT_FOUND', 'None'))
        .mockResolvedValueOnce({
          fileName: 'x.pdf',
          contentType: 'application/pdf',
          data: new TextEncoder().encode('<html>Error'),
        });

      const missing = await get(lakshmi, 'reports/RPT-1003/pdf').expect(409);
      expect(missing.body.code).toBe('DOCUMENT_NOT_READY');
      await get(lakshmi, 'reports/RPT-1003/pdf').expect(503);
      await expect(auditOf('report.downloaded')).resolves.toEqual([]);
    });
  });

  describe('a sensitive report', () => {
    const everythingAbout = async (id: string) =>
      JSON.stringify([
        (await get(lakshmi, 'reports').expect(200)).body,
        (await get(lakshmi, `reports/${id}`).expect(200)).body,
        (await get(lakshmi, `reports/${id}/pdf`).expect(409)).body,
      ]);

    it.each([
      [false, 'awaiting-review'],
      [null, 'collect-from-doctor'],
    ])('with release %s is %s, and nothing gives its results', async (released, status) => {
      const load = vi.spyOn(records, 'getReportPdf');
      const { reportId } = putReport({ category: 'HIV', releasedToPatient: released });

      const text = await everythingAbout(reportId);

      expect(text).not.toContain(SECRET);
      expect(text).toContain('REPORT_NOT_RELEASED');
      expect(load).not.toHaveBeenCalled();
      const report = reportSchema.parse((await get(lakshmi, `reports/${reportId}`)).body);
      expect(report).toMatchObject({ status, results: [], canDownload: false, needsUnlock: false });
      await announcements.announceNew();
      await expect(prisma.notification.count()).resolves.toBe(0);
      expect(push.sent).toEqual([]);
    });

    it('is held back in the mock hospital too', async () => {
      await expect(everythingAbout('RPT-1005')).resolves.not.toContain('Histopathology impression');
    });

    it('shows its results and gives its document once the doctor releases it', async () => {
      const { reportId } = putReport({ category: 'HIV', releasedToPatient: false });
      await get(lakshmi, `reports/${reportId}/pdf`).expect(409);

      putReport({ category: 'HIV', releasedToPatient: true });

      const report = reportSchema.parse((await get(lakshmi, `reports/${reportId}`)).body);
      expect(report).toMatchObject({ status: 'final', canDownload: true, needsUnlock: true });
      expect(report.results[0]!.value).toBe(SECRET);
      await get(lakshmi, `reports/${reportId}/pdf`).expect(200);
    });
  });

  describe('prescriptions and visits', () => {
    it('lists prescriptions, and opens one with every medicine', async () => {
      const list = prescriptionListSchema.parse(
        (await get(lakshmi, 'prescriptions').expect(200)).body,
      );
      expect(list.map(({ prescriptionId, canOrder }) => [prescriptionId, canOrder])).toEqual([
        ['RX-5002', false],
        ['RX-5001', true],
      ]);
      expect(list[1]!.medicineNames).toEqual(['Metformin 500 mg', 'Atorvastatin 10 mg']);

      const { body } = await get(lakshmi, 'prescriptions/RX-5001').expect(200);

      const prescription = prescriptionSchema.parse(body);
      expect(prescription.doctor!.doctorId).toBe('DR-022');
      expect(prescription.items[0]).toEqual({
        itemId: '1',
        medicineName: 'Metformin 500 mg',
        dose: '1 tablet',
        frequency: 'Twice a day',
        durationDays: 90,
        instructions: 'After meals',
        refillable: true,
      });
      await expect(auditOf('prescription.listed')).resolves.toHaveLength(1);
      await expect(auditOf('prescription.viewed')).resolves.toMatchObject([
        { entityId: 'RX-5001' },
      ]);
    });

    it('lists visits, and opens one', async () => {
      const list = visitListSchema.parse((await get(lakshmi, 'visits').expect(200)).body);
      expect(list.map(({ visitId }) => visitId)).toEqual(['V-9001', 'V-9002', 'ADM-7000']);
      expect(list[2]).toMatchObject({ type: 'inpatient', hasDischargeSummary: true });

      const visit = visitSchema.parse((await get(lakshmi, 'visits/V-9002').expect(200)).body);

      expect(visit.summary).toBe('Diabetes review. Continue current medicines.');
      await expect(auditOf('visit.viewed')).resolves.toMatchObject([{ entityId: 'V-9002' }]);
      const { body } = await get(lakshmi, 'visits/V-9002/discharge-summary').expect(409);
      expect(body.code).toBe('DOCUMENT_NOT_READY');
    });

    it('shows a patient who is still admitted', async () => {
      const [visit] = visitListSchema.parse((await get(kamala, 'visits').expect(200)).body);
      expect(visit).toMatchObject({ visitId: 'ADM-7001', endedAt: null });
    });
  });

  it.each([
    ['reports/RPT-1003', 'reports/NONE'],
    ['reports/RPT-1003/pdf', 'reports/NONE/pdf'],
    ['reports/RPT-1005/pdf', 'reports/NONE/pdf'],
    ['prescriptions/RX-5001', 'prescriptions/NONE'],
    ['prescriptions/RX-5001/pdf', 'prescriptions/NONE/pdf'],
    ['visits/ADM-7000', 'visits/NONE'],
    ['visits/ADM-7000/discharge-summary', 'visits/NONE/discharge-summary'],
    ['visits/V-9001/claim-documents', 'visits/NONE/claim-documents'],
  ])("%s of someone else looks like one that doesn't exist", async (theirs, unknown) => {
    const first = await get(kamala, theirs).expect(404);
    const second = await get(kamala, unknown).expect(404);

    expect(first.body).toEqual(second.body);
    await expect(
      prisma.auditLog.count({
        where: { profileId: kamala.profileId, entityType: { in: KINDS } },
      }),
    ).resolves.toBe(0);
  });

  it.each(['reports', 'prescriptions', 'visits'])(
    '%s need a sign-in and a linked profile',
    async (path) => {
      await api.call('get', path).expect(401);
      await get({ ...kamala, profileId: lakshmi.profileId }, path).expect(403);
    },
  );

  describe('the news that a report is ready', () => {
    const inbox = () => prisma.notification.findMany({ orderBy: { createdAt: 'asc' } });
    const position = async () => (await prisma.syncPosition.findFirst())?.syncedAt.getTime();
    const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE);
    const addPhone = ({ accountId }: Person, token: string) =>
      prisma.deviceToken.create({
        data: { accountId, deviceId: token, token, platform: 'ANDROID' },
      });
    /** Lets the links look older, for reports that became ready before the test. */
    const joinedLongAgo = () => prisma.profileLink.updateMany({ data: { createdAt: ago(9_999) } });

    it('names the person and the test, but no results', async () => {
      await addPhone(lakshmi, 'phone-1');
      const { fullName } = await prisma.profile.findUniqueOrThrow({
        where: { id: lakshmi.profileId },
      });
      putReport();

      await announcements.announceNew();

      const message = { title: 'New report', body: `${fullName} · Vitamin D` };
      const deepLink = '/report?id=RPT-T1';
      // The whole payload: there is nothing in it but this.
      expect(push.sent).toEqual([
        { ...message, deviceToken: 'phone-1', data: { deepLink, profileId: lakshmi.profileId } },
      ]);
      await expect(inbox()).resolves.toMatchObject([
        { ...message, deepLink, category: 'REPORTS', accountId: lakshmi.accountId },
      ]);
    });

    it('comes when a sensitive report is released, without naming the test', async () => {
      await addPhone(lakshmi, 'phone-1');
      const report = { title: 'HIV 1 and 2 Antibody', category: 'hiv' };
      putReport({ ...report, releasedToPatient: false });
      await announcements.announceNew();
      expect(push.sent).toEqual([]);

      putReport({ ...report, releasedToPatient: true });
      await announcements.announceNew();

      expect(push.sent).toHaveLength(1);
      const text = JSON.stringify([push.sent, await inbox()]);
      expect(text).toContain('Open the app to see it');
      expect(text).not.toMatch(/hiv|antibody/i);
      expect(text).not.toContain(SECRET);
    });

    it('goes to every linked account once, however often it is looked for', async () => {
      await prisma.profileLink.create({
        data: { accountId: kamala.accountId, profileId: lakshmi.profileId, relationship: 'OTHER' },
      });
      await addPhone(lakshmi, 'phone-1');
      await addPhone(kamala, 'phone-2');
      putReport();

      await Promise.all([announcements.announceNew(), announcements.announceNew()]);
      await announcements.announceNew();
      // A later correction by the lab.
      putReport({ changedAt: new Date().toISOString() });
      await announcements.announceNew();

      const accounts = (await inbox()).map(({ accountId }) => accountId);
      expect(accounts.sort()).toEqual([lakshmi.accountId, kamala.accountId].sort());
      expect(push.sent.map(({ deviceToken }) => deviceToken).sort()).toEqual([
        'phone-1',
        'phone-2',
      ]);
    });

    it('does not come for unfinished reports, strangers, or a link that has ended', async () => {
      putReport({ status: 'partial', reportedAt: undefined });
      putReport({ reportId: 'RPT-T2', patientId: 'MRN-NOT-IN-THE-APP' });
      putReport({ reportId: 'RPT-T3', patientId: kamala.patientId });
      await prisma.profileLink.updateMany({
        where: { profileId: kamala.profileId },
        data: { endedAt: new Date(), endReason: 'REMOVED_BY_HOLDER' },
      });

      await announcements.announceNew();

      await expect(inbox()).resolves.toEqual([]);
      await expect(prisma.reportAnnouncement.count()).resolves.toBe(0);
    });

    it('does not come for a report from before the patient joined, even if it changes', async () => {
      putReport({ reportedAt: ago(5).toISOString() });
      await announcements.announceNew();
      await expect(inbox()).resolves.toEqual([]);
    });

    it('is not lost when the hospital system is down for an hour', async () => {
      await joinedLongAgo();
      await announcements.announceNew();
      const syncedAt = ago(60);
      await prisma.syncPosition.updateMany({ data: { syncedAt } });
      const time = ago(50).toISOString();
      putReport({ reportedAt: time, changedAt: time });
      vi.spyOn(records, 'listReportChanges').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'Down'),
      );

      await expect(announcements.announceNew()).rejects.toThrow('Down');
      await expect(position()).resolves.toBe(syncedAt.getTime());
      await announcements.announceNew();

      await expect(inbox()).resolves.toHaveLength(1);
      expect(await position()).toBeGreaterThan(syncedAt.getTime());
    });

    it('is tried again for the one report that failed, and logs no health data', async () => {
      const logged: unknown[] = [];
      for (const level of ['log', 'warn', 'error'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation((...args) => void logged.push(args));
      }
      await addPhone(lakshmi, 'phone-1');
      await announcements.announceNew();
      const before = await position();
      putReport();
      putReport({ reportId: 'RPT-T2', title: 'Iron' });
      vi.spyOn(prisma, '$transaction').mockImplementationOnce((() =>
        Promise.reject(new Error('Connection lost'))) as never);

      await expect(announcements.announceNew()).rejects.toThrow('1 reports');
      await expect(position()).resolves.toBe(before);
      await expect(inbox()).resolves.toHaveLength(1);
      await announcements.announceNew();

      await expect(inbox()).resolves.toHaveLength(2);
      expect(push.sent).toHaveLength(2);
      expect(await position()).toBeGreaterThan(before!);
      const text = JSON.stringify(logged);
      expect(text).toContain('RPT-T1');
      expect(text).not.toMatch(/Vitamin|Iron|Asha/);
      expect(text).not.toContain(SECRET);
    });

    it('never moves the position back', async () => {
      const ahead = new Date(Date.now() + 5 * MINUTE);
      await prisma.syncPosition.create({ data: { name: 'reports', syncedAt: ahead } });
      await announcements.announceNew();
      await expect(position()).resolves.toBe(ahead.getTime());
    });

    it('is looked for by the job that runs every minute', async () => {
      putReport();
      const queue = api.app.get<Queue>(getQueueToken(REPORT_QUEUE));

      await queue.add('sync', {});

      await vi.waitFor(async () => expect(await inbox()).toHaveLength(1), 10_000);
    });
  });

  describe('the documents for an insurance claim', () => {
    const PACK = 'visits/V-9001/claim-documents';
    const bills = () => (api.app.get(BillingPort) as unknown as { bills: Map<string, Bill> }).bills;
    let before: Map<string, Bill>;

    beforeEach(() => {
      before = new Map(bills());
    });
    afterEach(() => {
      bills().clear();
      for (const [id, bill] of before) bills().set(id, bill);
    });

    const changeBill = (billId: string, changes: Partial<Bill>) =>
      bills().set(billId, { ...bills().get(billId)!, ...changes });
    const offered = async (visitId: string) =>
      visitSchema.parse((await get(lakshmi, `visits/${visitId}`).expect(200)).body)
        .hasClaimDocuments;
    const contents = async (path: string) => {
      const { body, headers } = await pdf(lakshmi, path).expect(200);
      expect(headers['content-type']).toBe('application/pdf');
      return (await pdfText(body as Buffer)).split('\n');
    };

    it('has the bills, receipts, reports and prescriptions of the visit, and is audited', async () => {
      const { startedAt } = (await records.getVisit('V-9001'))!;
      putReport({ title: 'HIV test', category: 'hiv', collectedAt: startedAt });
      putReport({ reportId: 'RPT-T2', title: 'Other day' });
      putReport({
        reportId: 'RPT-T3',
        title: 'Other branch',
        collectedAt: startedAt,
        branchId: 'BR-BEG',
      });
      putReport({
        reportId: 'RPT-T4',
        title: 'Unfinished',
        collectedAt: startedAt,
        status: 'partial',
      });
      await expect(offered('V-9001')).resolves.toBe(true);

      const text = await contents(PACK);

      for (const title of ['Bill BILL-8001', 'Bill BILL-8004', 'Receipt RCPT-BILL-8001']) {
        expect(text).toContain(title);
      }
      expect(text.filter((line) => line.startsWith('Report: ')).length).toBeGreaterThan(0);
      expect(text.some((line) => line.startsWith('Prescription of '))).toBe(true);
      // The lines of the bill itself, so it is really inside.
      expect(text.join(' ')).toContain('Consultation');
      for (const other of ['HIV', 'Other day', 'Other branch', 'Unfinished', 'BILL-8002']) {
        expect(text.join(' ')).not.toContain(other);
      }
      await expect(auditOf('claim_pack.downloaded')).resolves.toMatchObject([
        { entityId: 'V-9001', entityType: 'claim_pack' },
      ]);
    });

    it('has the final bill and the discharge summary of a hospital stay', async () => {
      await expect(offered('ADM-7000')).resolves.toBe(false);
      bills().set('BILL-STAY', {
        ...bills().get('BILL-8001')!,
        billId: 'BILL-STAY',
        kind: 'inpatient',
        admissionId: 'ADM-7000',
        // The final bill can come days later.
        issuedAt: new Date().toISOString(),
      });

      const text = await contents('visits/ADM-7000/claim-documents');

      expect(text).toContain('Bill BILL-STAY');
      expect(text).toContain('Discharge summary');
      expect(text).not.toContain('not ready');
    });

    it('has the receipt for a consultation fee that was paid in the app', async () => {
      const { startedAt, doctorId, branchId, patientId } = (await records.getVisit('V-9002'))!;
      const appointment: HisAppointment = {
        appointmentId: 'AP-FEE',
        patientId,
        doctorId,
        branchId,
        mode: 'in-person',
        startsAt: startedAt,
        endsAt: startedAt,
        status: 'completed',
      };
      vi.spyOn(api.app.get(SchedulingPort), 'listAppointments').mockResolvedValue([appointment]);
      await expect(offered('V-9002')).resolves.toBe(false);
      const payment = await prisma.paymentAttempt.create({
        data: {
          accountId: lakshmi.accountId,
          profileId: lakshmi.profileId,
          branchId,
          purpose: 'APPOINTMENT',
          targetId: 'hold-1',
          appointmentId: 'AP-FEE',
          amountPaise: 80_000,
          status: 'PAID',
          outcome: 'BOOKED',
          idempotencyKey: 'claim-pack-fee',
          gatewayPaymentId: 'pay_claim_pack',
          paidAt: new Date(startedAt),
        },
      });

      const text = await contents('visits/V-9002/claim-documents');

      expect(text).toContain(`Receipt ${payment.id}`);
      expect(text).toContain('Consultation fee, booking AP-FEE');
    });

    it.each([
      ['something is still to pay', { balancePaise: 100 }],
      ['an insurer covered a part', { insuranceCoveredPaise: 100 }],
    ])('is not there when %s', async (_why, changes) => {
      changeBill('BILL-8001', changes);

      await expect(offered('V-9001')).resolves.toBe(false);
      const { body } = await get(lakshmi, PACK).expect(409);
      expect(body.code).toBe('CLAIM_PACK_NOT_AVAILABLE');
      await expect(auditOf('claim_pack.downloaded')).resolves.toHaveLength(0);
    });

    it('fails as a whole when a document cannot be read', async () => {
      vi.spyOn(records, 'getPrescriptionPdf').mockResolvedValue({
        fileName: 'x.pdf',
        contentType: 'application/pdf',
        data: new TextEncoder().encode('%PDF-1.7 broken'),
      });
      const { body } = await get(lakshmi, PACK).expect(409);
      expect(body.code).toBe('DOCUMENT_NOT_READY');
      await expect(auditOf('claim_pack.downloaded')).resolves.toHaveLength(0);
    });

    it('does not keep anyone from reading a visit while billing is down', async () => {
      const down = new PortError('UNAVAILABLE', 'down');
      vi.spyOn(api.app.get(BillingPort), 'listBills').mockRejectedValue(down);
      await expect(offered('V-9001')).resolves.toBe(false);
    });
  });

  it('names a document after the Indian day of the sample', async () => {
    const collectedAt = '2026-12-01T20:00:00Z';
    putReport({ collectedAt });
    const { headers } = await pdf(lakshmi, 'reports/RPT-T1/pdf').expect(200);
    expect(headers['content-disposition']).toContain('report-2026-12-02.pdf');
    expect(indianDate(Date.parse(collectedAt))).toBe('2026-12-02');
  });
});
