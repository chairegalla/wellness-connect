import { randomUUID } from 'node:crypto';
import {
  appointmentListSchema,
  changedToInPersonSchema,
  doctorJoinedSchema,
  doctorVisitSchema,
  joinedVisitSchema,
  joinTooEarlySchema,
  telemedicineConsentRequiredSchema,
  videoVisitSchema,
  type ConsultationOutcome,
} from '@wellness/contracts';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppConfigService } from '../app-config/app-config.service.js';
import { ChangeService } from '../appointments/change.service.js';
import { HospitalChangeService } from '../appointments/hospital-change.service.js';
import { NoShowService } from '../appointments/no-show.service.js';
import { DAY_MS } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { MockPaymentGatewayAdapter } from '../integrations/mock/mock-payment-gateway.adapter.js';
import type { MockPushAdapter } from '../integrations/mock/mock-push.adapter.js';
import type { MockSchedulingAdapter } from '../integrations/mock/mock-scheduling.adapter.js';
import type { MockVideoAdapter } from '../integrations/mock/mock-video.adapter.js';
import { PortError } from '../integrations/ports/common.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import { PushSender } from '../integrations/ports/push.port.js';
import { RecordsPort } from '../integrations/ports/records.port.js';
import {
  SchedulingPort,
  type ConsultationMode,
  type HisAppointment,
  type Slot,
} from '../integrations/ports/scheduling.port.js';
import { VideoProvider } from '../integrations/ports/video.port.js';
import { RecordsModule } from '../records/records.module.js';
import { openDoctorPage } from '../testing/browser-page.js';
import { TestApi } from '../testing/test-api.js';
import { VideoModule } from './video.module.js';
import { VisitFollowService } from './visit-follow.service.js';

const ASHA = { mobile: '+919555600001', dateOfBirth: '1990-01-15' };
const RAVI = { mobile: '+919555600002', dateOfBirth: '1985-06-20' };
const DOCTOR = 'DR-001';
const MINUTE = 60_000;
const FEE = 48_000;
const WAIT = { timeout: 15_000, interval: 50 };
const PARACETAMOL = {
  medicineName: 'Paracetamol 650 mg',
  dose: '1 tablet',
  frequency: 'Twice a day',
  durationDays: 3,
};
const OUTCOME: ConsultationOutcome = { summary: 'Rest for two days.', medicines: [PARACETAMOL] };

interface Person {
  accessToken: string;
  accountId: string;
  profileId: string;
  hisPatientId: string;
}

describe('video visits', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let scheduling: MockSchedulingAdapter;
  let hisAppointments: Map<string, HisAppointment>;
  let doctorLinks: Map<string, string>;
  let video: MockVideoAdapter;
  let gateway: MockPaymentGatewayAdapter;
  let push: MockPushAdapter;
  let follower: VisitFollowService;
  let noShows: NoShowService;
  let asha: Person;
  let ravi: Person;

  beforeAll(async () => {
    api = await TestApi.start([VideoModule, RecordsModule]);
    prisma = api.prisma;
    scheduling = api.app.get(SchedulingPort);
    ({ appointments: hisAppointments, doctorLinks } = scheduling as unknown as {
      appointments: Map<string, HisAppointment>;
      doctorLinks: Map<string, string>;
    });
    video = api.app.get(VideoProvider);
    gateway = api.app.get(PaymentGateway);
    push = api.app.get(PushSender);
    follower = api.app.get(VisitFollowService);
    noShows = api.app.get(NoShowService);
  }, 180_000);

  beforeEach(async () => {
    await api.reset();
    push.sent.length = 0;
    asha = await join(ASHA);
    ravi = await join(RAVI);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // Registering again finds the same patients in the mock hospital.
    for (const [id, { patientId }] of hisAppointments) {
      if ([asha, ravi].some((person) => person.hisPatientId === patientId)) {
        hisAppointments.delete(id);
      }
    }
  });
  afterAll(() => api?.stop());

  async function join(person: { mobile: string; dateOfBirth: string }): Promise<Person> {
    const { accessToken, accountId, profile } = await api.register(person);
    const { hisPatientId } = await prisma.profile.findUniqueOrThrow({ where: { id: profile.id } });
    return { accessToken, accountId, profileId: profile.id, hisPatientId };
  }

  /** A video consultation that starts this long from now. */
  async function addVisit(startsIn: number, changes: Partial<HisAppointment> = {}) {
    const start = Date.now() + startsIn;
    const appointment: HisAppointment = {
      appointmentId: randomUUID(),
      patientId: asha.hisPatientId,
      doctorId: DOCTOR,
      branchId: 'BR-AMP',
      mode: 'video',
      startsAt: new Date(start).toISOString(),
      endsAt: new Date(start + 15 * MINUTE).toISOString(),
      status: 'booked',
      ...changes,
    };
    hisAppointments.set(appointment.appointmentId, appointment);
    await noShows.plan(asha.profileId, appointment);
    return appointment.appointmentId;
  }
  /** Lets time pass: the consultation now starts this long from now. */
  async function passTo(id: string, startsIn: number) {
    const startsAt = new Date(Date.now() + startsIn);
    hisAppointments.set(id, { ...hisAppointments.get(id)!, startsAt: startsAt.toISOString() });
    await prisma.videoVisit.updateMany({ where: { appointmentId: id }, data: { startsAt } });
    const dueAt = new Date(startsAt.getTime() + 30 * MINUTE);
    await prisma.videoNoShowCheck.updateMany({ where: { appointmentId: id }, data: { dueAt } });
  }
  const statusOf = (id: string) => hisAppointments.get(id)!.status;
  const rowOf = (appointmentId: string) =>
    prisma.videoVisit.findFirstOrThrow({
      where: { appointmentId },
      orderBy: { startsAt: 'desc' },
    });

  async function pay(appointmentId: string) {
    const id = randomUUID();
    const { gatewayOrderId } = await gateway.createOrder({
      amountPaise: FEE,
      currency: 'INR',
      receipt: id,
      idempotencyKey: id,
    });
    const { payment } = gateway.simulatePayment(gatewayOrderId);
    await prisma.paymentAttempt.create({
      data: {
        id,
        accountId: asha.accountId,
        profileId: asha.profileId,
        branchId: 'BR-AMP',
        purpose: 'APPOINTMENT',
        targetId: randomUUID(),
        appointmentId,
        amountPaise: FEE,
        status: 'PAID',
        idempotencyKey: id,
        gatewayOrderId,
        gatewayPaymentId: payment.gatewayPaymentId,
        paidAt: new Date(),
      },
    });
  }
  /** The fee has gone back once, in full. */
  const isRefunded = () =>
    vi.waitFor(async () => {
      await expect(prisma.refund.findMany()).resolves.toMatchObject([
        { amountPaise: FEE, gatewayRefundId: expect.any(String) },
      ]);
    }, WAIT);

  const call = (method: 'get' | 'post', path: string, body?: object, person = asha) =>
    api.call(method, path, body, person.accessToken, person.profileId);
  const read = async (id: string) =>
    videoVisitSchema.parse((await call('get', `video-visits/${id}`).expect(200)).body);
  const agree = async (id: string, person = asha) => {
    const body = { textVersion: '1.0' };
    const answer = await call('post', `video-visits/${id}/consent`, body, person).expect(200);
    return videoVisitSchema.parse(answer.body);
  };
  const askToJoin = (id: string, person = asha) =>
    call('post', `video-visits/${id}/join`, undefined, person);
  async function joinCall(id: string, person = asha) {
    await agree(id, person);
    return joinedVisitSchema.parse((await askToJoin(id, person).expect(200)).body);
  }
  const refusal = async (request: ReturnType<typeof call>, status = 409) =>
    (await request.expect(status)).body;

  /** A request of the doctor, with the link that the hospital has got. */
  async function asDoctor(method: 'get' | 'post', id: string, step = '', body?: object) {
    if (!doctorLinks.has(id)) await follower.follow(await rowOf(id));
    const [visitId, key] = doctorLinks.get(id)!.split('#')[1]!.split('.');
    const request = api.call(method, `doctor-visits/${visitId}${step}`, body);
    return request.set('X-Doctor-Key', key!);
  }
  async function doctorSees(id: string) {
    const { status, body } = await asDoctor('get', id);
    expect(status).toBe(200);
    return doctorVisitSchema.parse(body);
  }
  async function doctorDoes(id: string, step: string, body?: object) {
    const answer = await asDoctor('post', id, step, body);
    expect([answer.status, answer.body.code], step).toEqual([200, undefined]);
    return answer.body;
  }
  const doctorIsRefused = async (id: string, step: string, body?: object) =>
    (await asDoctor('post', id, step, body)).body.code;
  /** Both are in the call, which started a minute ago. */
  async function startCall() {
    const id = await addVisit(-MINUTE);
    await joinCall(id);
    await doctorDoes(id, '/join');
    return id;
  }

  const inbox = () =>
    prisma.notification.findMany({
      where: { accountId: asha.accountId },
      orderBy: { createdAt: 'asc' },
    });
  const audited = (action: string, entityId: string) =>
    prisma.auditLog.count({ where: { action, entityId } });

  async function freeSlot(mode: ConsultationMode): Promise<Slot> {
    const slots = await scheduling.listSlots({
      doctorId: DOCTOR,
      branchId: 'BR-AMP',
      mode,
      from: new Date(Date.now() + DAY_MS).toISOString(),
      to: new Date(Date.now() + 14 * DAY_MS).toISOString(),
    });
    return slots[0]!;
  }
  const choose = (id: string, how: 'reschedule' | 'in-person', { branchId, slotId }: Slot) =>
    call('post', `appointments/${id}/${how}`, { branchId, slotId });

  describe('the join window', () => {
    it('is closed until 10 minutes before the start, and the app knows when it opens', async () => {
      const id = await addVisit(10 * MINUTE + 10_000);
      const visit = await agree(id);
      const start = Date.parse(hisAppointments.get(id)!.startsAt);

      expect(visit.state).toBe('early');
      expect(Date.parse(visit.opensAt)).toBe(start - 10 * MINUTE);
      expect(Date.parse(visit.closesAt)).toBe(start + 30 * MINUTE);
      const refused = await refusal(askToJoin(id));
      expect(refused.code).toBe('JOIN_TOO_EARLY');
      expect(joinTooEarlySchema.parse(refused).opensAt).toBe(visit.opensAt);
      await expect(doctorIsRefused(id, '/join')).resolves.toBe('JOIN_TOO_EARLY');
      expect((await rowOf(id)).roomId).toBeNull();
    });

    it('opens then, with a token that ends when the window closes', async () => {
      const id = await addVisit(10 * MINUTE - 1_000);

      const joined = await joinCall(id);

      const visit = await read(id);
      expect(visit.state).toBe('open');
      expect(joined.expiresAt).toBe(visit.closesAt);
      expect(joined.roomUrl).not.toContain(joined.token);
      // Again, after the app was closed by mistake.
      const again = joinedVisitSchema.parse((await askToJoin(id).expect(200)).body);
      expect(again.roomUrl).toBe(joined.roomUrl);
      expect(again.token).not.toBe(joined.token);
    });

    it('is open until 30 minutes after the start', async () => {
      const id = await startCall();
      await passTo(id, -30 * MINUTE + 10_000);
      await askToJoin(id).expect(200);

      await passTo(id, -30 * MINUTE - 1);

      expect((await refusal(askToJoin(id))).code).toBe('VISIT_OVER');
      await expect(doctorIsRefused(id, '/join')).resolves.toBe('VISIT_OVER');
      expect((await read(id)).state).toBe('over');
    });

    it.each(['cancelled', 'no-show', 'completed'] as const)(
      'is closed when the appointment is %s',
      async (status) => {
        const id = await addVisit(0);
        await agree(id);
        hisAppointments.set(id, { ...hisAppointments.get(id)!, status });

        expect((await refusal(askToJoin(id))).code).toBe('VISIT_OVER');
        expect((await read(id)).state).toBe('over');
      },
    );
  });

  describe('the room', () => {
    it('is the same for both, is not recorded, and gets no name of the patient', async () => {
      const id = await addVisit(0);
      const createRoom = vi.spyOn(video, 'createRoom');
      const createToken = vi.spyOn(video, 'createJoinToken');

      const { roomUrl } = await joinCall(id);
      const { url } = doctorJoinedSchema.parse(await doctorDoes(id, '/join'));

      expect(url.startsWith(roomUrl)).toBe(true);
      expect(createRoom).toHaveBeenCalledTimes(1);
      await expect(createRoom.mock.results[0]!.value).resolves.toMatchObject({ isRecorded: false });
      const requests = createToken.mock.calls.map(([request]) => request);
      expect(requests.map(({ role, displayName }) => [role, displayName])).toEqual([
        ['patient', 'Patient'],
        ['doctor', 'Dr. Ananya Rao'],
      ]);
      expect(JSON.stringify(requests)).not.toContain(asha.hisPatientId);
      expect(JSON.stringify(requests)).not.toContain('Asha');
    });

    it('is not used when the provider would record it', async () => {
      const id = await addVisit(0);
      await agree(id);
      vi.spyOn(video, 'createRoom').mockResolvedValue({
        roomId: 'recorded',
        expiresAt: new Date().toISOString(),
        isRecorded: true,
      });
      await askToJoin(id).expect(503);
      expect((await rowOf(id)).roomId).toBeNull();
    });

    it('lets in neither another patient nor anyone without the link of the doctor', async () => {
      const id = await addVisit(0);
      await agree(id);

      expect((await refusal(askToJoin(id, ravi), 404)).code).toBe('APPOINTMENT_NOT_FOUND');
      await call('get', `video-visits/${id}`, undefined, ravi).expect(404);
      const foreign = { ...ravi, profileId: asha.profileId };
      expect((await refusal(askToJoin(id, foreign), 403)).code).toBe('PROFILE_NOT_LINKED');
      await api.call('post', `video-visits/${id}/join`).expect(401);

      const { id: visitId } = await rowOf(id);
      const other = await addVisit(MINUTE);
      await follower.followAll();
      const otherKey = doctorLinks.get(other)!.split('.').at(-1)!;
      for (const key of ['', 'x', otherKey]) {
        for (const [method, step] of [
          ['get', ''],
          ['post', '/join'],
          ['post', '/identity'],
        ] as const) {
          const request = api.call(method, `doctor-visits/${visitId}${step}`);
          const { body } = await request.set('X-Doctor-Key', key).expect(404);
          expect(body.code).toBe('VISIT_NOT_FOUND');
        }
      }
      await api.call('get', 'doctor-visits/x').expect(404);
      expect((await rowOf(id)).roomId).toBeNull();
    });

    it('is only for video consultations', async () => {
      const id = await addVisit(0, { mode: 'in-person' });
      expect((await refusal(askToJoin(id), 404)).code).toBe('VISIT_NOT_FOUND');
    });
  });

  describe('the consent', () => {
    it('is needed before joining, and is recorded once with its version', async () => {
      const id = await addVisit(0);
      expect((await read(id)).hasConsented).toBe(false);

      const refused = await refusal(askToJoin(id));
      expect(refused.code).toBe('CONSENT_REQUIRED');
      const { currentVersions } = telemedicineConsentRequiredSchema.parse(refused);
      expect(currentVersions.telemedicine).toBe((await read(id)).consentVersion);
      expect((await rowOf(id)).roomId).toBeNull();

      await Promise.all([agree(id), agree(id)]);
      expect((await agree(id)).hasConsented).toBe(true);

      const type = 'TELEMEDICINE' as const;
      await expect(prisma.consent.findMany({ where: { type } })).resolves.toMatchObject([
        {
          accountId: asha.accountId,
          profileId: asha.profileId,
          textVersion: '1.0',
          relationship: 'SELF',
          referenceId: id,
          grantedAt: expect.any(Date),
        },
      ]);
      await expect(audited('consent.given', id)).resolves.toBe(1);
      await askToJoin(id).expect(200);
    });

    it('counts for one consultation only, and for the text of today', async () => {
      const first = await addVisit(0);
      const second = await addVisit(MINUTE);
      await agree(first);
      expect((await refusal(askToJoin(second))).code).toBe('CONSENT_REQUIRED');

      const old = call('post', `video-visits/${second}/consent`, { textVersion: '0.9' });
      expect((await refusal(old)).code).toBe('CONSENT_REQUIRED');

      await prisma.consent.updateMany({
        where: { referenceId: first },
        data: { textVersion: '0.9' },
      });
      expect((await refusal(askToJoin(first))).code).toBe('CONSENT_REQUIRED');
      await agree(first);
      await askToJoin(first).expect(200);
    });

    it('is given by the account holder who joins for a family member', async () => {
      const id = await addVisit(0);
      const link = { accountId: ravi.accountId, profileId: asha.profileId };
      await prisma.profileLink.create({ data: { ...link, relationship: 'SPOUSE' } });
      const spouse = { ...ravi, profileId: asha.profileId };
      await agree(id);
      // The consent of one account is not that of the other.
      expect((await refusal(askToJoin(id, spouse))).code).toBe('CONSENT_REQUIRED');

      await joinCall(id, spouse);

      const where = { accountId: ravi.accountId, referenceId: id };
      await expect(prisma.consent.findFirst({ where })).resolves.toMatchObject({
        profileId: asha.profileId,
        relationship: 'SPOUSE',
      });
      expect((await doctorSees(id)).accountHolder).toEqual({
        name: 'Asha Kumari',
        relationship: 'spouse',
      });
      await askToJoin(id).expect(200);
      expect((await doctorSees(id)).accountHolder).toBeNull();
    });
  });

  describe('declining the consent', () => {
    it('leaves a visit in person, also when it is too late to cancel', async () => {
      const id = await addVisit(5 * MINUTE);
      await pay(id);
      const late = await refusal(call('post', `appointments/${id}/cancel`));
      expect(late.code).toBe('TOO_LATE_TO_CHANGE');
      const slot = await freeSlot('in-person');

      const { body } = await choose(id, 'in-person', slot).expect(200);

      const { appointment, feeDuePaise } = changedToInPersonSchema.parse(body);
      expect(appointment).toMatchObject({
        appointmentId: id,
        mode: 'in-person',
        status: 'confirmed',
        startsAt: slot.startsAt,
      });
      expect(feeDuePaise).toBe(60_000);
      // The video fee goes back, as the visit is paid at the branch.
      await isRefunded();
      await expect(prisma.videoNoShowCheck.count()).resolves.toBe(0);
      await expect(
        prisma.appointmentReminder.count({ where: { appointmentId: id } }),
      ).resolves.toBeGreaterThan(0);
      await follower.followAll();
      expect((await rowOf(id)).closedAt).not.toBeNull();
      await call('get', `video-visits/${id}`).expect(404);

      // Cancelling it later does not refund the fee a second time.
      await call('post', `appointments/${id}/cancel`).expect(200);
      await api.app.get(ChangeService).settle(id);
      await isRefunded();
    });

    it('is no way around the 2 hours for someone who has agreed', async () => {
      const id = await addVisit(5 * MINUTE);
      await agree(id);
      const { code } = await refusal(choose(id, 'in-person', await freeSlot('in-person')));
      expect(code).toBe('TOO_LATE_TO_CHANGE');

      await passTo(id, DAY_MS);
      await choose(id, 'in-person', await freeSlot('in-person')).expect(200);
    });

    it('refunds nothing when the slot has just gone, and later when the answer is lost', async () => {
      const id = await addVisit(5 * MINUTE);
      await pay(id);
      const slot = await freeSlot('in-person');
      const move = scheduling.rescheduleAppointment.bind(scheduling);
      const spy = vi
        .spyOn(scheduling, 'rescheduleAppointment')
        .mockRejectedValueOnce(new PortError('CONFLICT', 'Taken'));
      expect((await refusal(choose(id, 'in-person', slot))).code).toBe('SLOT_TAKEN');
      await expect(prisma.refund.count()).resolves.toBe(0);

      spy.mockImplementationOnce(async (...request) => {
        await move(...request);
        throw new PortError('UNAVAILABLE', 'No answer');
      });
      await choose(id, 'in-person', slot).expect(503);
      await prisma.refund.updateMany({ data: { createdAt: new Date(Date.now() - DAY_MS) } });
      await api.app.get(ChangeService).settleStuck();

      await isRefunded();
    });
  });

  describe('a doctor who does not join', () => {
    it('has missed it after 15 minutes, and the patient is offered the choice', async () => {
      const id = await addVisit(-15 * MINUTE + 10_000);
      await pay(id);
      await joinCall(id);
      await follower.followAll();
      expect((await read(id)).state).toBe('open');
      await passTo(id, -15 * MINUTE);

      await Promise.all([follower.followAll(), follower.followAll()]);
      await follower.followAll();

      expect((await read(id)).state).toBe('missed-by-doctor');
      const messages = await inbox();
      expect(messages).toMatchObject([
        {
          profileId: asha.profileId,
          category: 'APPOINTMENTS',
          title: 'The doctor did not join',
          deepLink: `/appointment?id=${id}`,
        },
      ]);
      expect(messages[0]!.body).toContain('full refund');
      await expect(audited('appointment.missed_by_doctor', id)).resolves.toBe(1);
      expect((await refusal(askToJoin(id))).code).toBe('DOCTOR_MISSED_VISIT');
      await expect(doctorIsRefused(id, '/join')).resolves.toBe('DOCTOR_MISSED_VISIT');
      expect((await doctorSees(id)).state).toBe('missed');

      // The patient is never marked as no-show for it.
      await passTo(id, -31 * MINUTE);
      await noShows.plan(asha.profileId, hisAppointments.get(id)!);
      await noShows.check(id);
      expect(statusOf(id)).toBe('booked');
      const list = await call('get', 'appointments').expect(200);
      const { upcoming } = appointmentListSchema.parse(list.body);
      expect(upcoming.map(({ appointmentId }) => appointmentId)).toEqual([id]);
    });

    it('counts as absent when they only asked for the token', async () => {
      const id = await addVisit(0);
      vi.spyOn(video, 'simulateJoin').mockReturnValue(undefined);
      await doctorDoes(id, '/join');
      await passTo(id, -16 * MINUTE);

      await follower.followAll();

      expect((await read(id)).state).toBe('missed-by-doctor');
    });

    it('costs nothing when the patient wants the money back', async () => {
      const id = await addVisit(-15 * MINUTE);
      await pay(id);
      await follower.followAll();

      await call('post', `appointments/${id}/cancel`).expect(200);

      await isRefunded();
      expect(statusOf(id)).toBe('cancelled');
      expect((await read(id)).state).toBe('over');
    });

    it('can be seen at another time without a new payment, from the beginning', async () => {
      const id = await addVisit(-15 * MINUTE);
      await pay(id);
      await joinCall(id);
      await follower.followAll();
      const oldLink = doctorLinks.get(id);
      const slot = await freeSlot('video');

      await choose(id, 'reschedule', slot).expect(200);
      await follower.followAll();

      await expect(read(id)).resolves.toMatchObject({ state: 'early', hasConsented: true });
      await expect(prisma.refund.count()).resolves.toBe(0);
      expect(doctorLinks.get(id)).not.toBe(oldLink);
      await expect(rowOf(id)).resolves.toMatchObject({
        startsAt: new Date(slot.startsAt),
        roomId: null,
        patientJoinedAt: null,
        doctorMissedAt: null,
      });
      await expect(prisma.videoNoShowCheck.count()).resolves.toBe(1);
    });

    it('can be seen in person, with a refund of the video fee', async () => {
      const id = await addVisit(-15 * MINUTE);
      await pay(id);
      await joinCall(id);
      await follower.followAll();

      await choose(id, 'in-person', await freeSlot('in-person')).expect(200);

      await isRefunded();
    });

    it('is not judged while the video provider does not answer', async () => {
      const id = await startCall();
      await passTo(id, -16 * MINUTE);
      const down = vi
        .spyOn(video, 'getAttendance')
        .mockRejectedValue(new PortError('UNAVAILABLE', 'Down'));
      await expect(follower.followAll()).rejects.toThrow('1 video visits');
      expect((await read(id)).state).toBe('open');

      down.mockRestore();
      await follower.followAll();

      expect((await read(id)).state).toBe('open');
      expect((await rowOf(id)).doctorJoinedAt).not.toBeNull();
    });
  });

  describe('a patient who does not join', () => {
    it('is marked as no-show when the doctor was there', async () => {
      const id = await addVisit(0);
      await doctorDoes(id, '/join');
      await passTo(id, -31 * MINUTE);
      await follower.followAll();
      await noShows.check(id);

      expect(statusOf(id)).toBe('no-show');
      expect((await inbox()).map(({ title }) => title)).toEqual(['Missed video consultation']);
      await follower.followAll();
      expect((await rowOf(id)).closedAt).not.toBeNull();
    });

    it('is not marked when they were there, also if nobody has noticed yet', async () => {
      const id = await startCall();
      await passTo(id, -31 * MINUTE);

      await noShows.check(id);

      expect(statusOf(id)).toBe('booked');
      await expect(prisma.videoNoShowCheck.count()).resolves.toBe(0);
      await expect(inbox()).resolves.toEqual([]);
    });

    it('is not checked any more once they have joined', async () => {
      const id = await startCall();
      await follower.followAll();
      await expect(prisma.videoNoShowCheck.count()).resolves.toBe(0);
      expect((await rowOf(id)).patientJoinedAt).not.toBeNull();
    });

    it('is not marked while video consultations are turned off', async () => {
      const id = await addVisit(0);
      await doctorDoes(id, '/join');
      await passTo(id, -31 * MINUTE);
      vi.spyOn(api.app.get(AppConfigService), 'isOn').mockReturnValue(false);
      await noShows.check(id);
      expect(statusOf(id)).toBe('booked');
    });
  });

  describe('the doctor', () => {
    it('gets a link from the hospital, with a key that is not stored', async () => {
      const id = await addVisit(DAY_MS);
      await follower.followAll();

      const link = doctorLinks.get(id)!;
      const row = await rowOf(id);
      expect(link).toMatch(new RegExp(`^https://doctor.example/visit#${row.id}\\.[\\w-]{43}$`));
      expect(JSON.stringify(row)).not.toContain(link.split('.').at(-1));
      const save = vi.spyOn(scheduling, 'saveDoctorLink');
      await follower.followAll();
      expect(save).not.toHaveBeenCalled();
    });

    it('gets another one when the answer of the hospital was lost', async () => {
      const id = await addVisit(DAY_MS);
      vi.spyOn(scheduling, 'saveDoctorLink').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'No answer'),
      );
      await expect(follower.followAll()).rejects.toThrow('1 video visits');
      await Promise.all([follower.followAll(), follower.followAll()]);
      await follower.followAll();
      await expect(doctorSees(id)).resolves.toMatchObject({ state: 'early' });
    });

    it('sees who the patient is, which is logged', async () => {
      const id = await addVisit(0);

      const { patient, accountHolder, isIdentityConfirmed } = await doctorSees(id);

      expect(patient).toEqual({
        name: 'Asha Kumari',
        age: expect.any(Number),
        gender: 'female',
        hospitalId: asha.hisPatientId,
      });
      expect(patient.age).toBeGreaterThanOrEqual(36);
      expect([accountHolder, isIdentityConfirmed]).toEqual([null, false]);
      await expect(
        prisma.auditLog.findFirst({ where: { action: 'video_visit.viewed', entityId: id } }),
      ).resolves.toMatchObject({
        actorType: 'STAFF',
        actorId: DOCTOR,
        profileId: asha.profileId,
      });
    });

    it('cannot use the link any more a day after the start', async () => {
      const id = await startCall();
      await passTo(id, -DAY_MS - 1);
      expect((await asDoctor('get', id)).body.code).toBe('VISIT_NOT_FOUND');
    });

    it('confirms the identity once the patient is in the call', async () => {
      const id = await addVisit(0);
      await doctorDoes(id, '/join');
      await expect(doctorIsRefused(id, '/identity')).resolves.toBe('CALL_NOT_STARTED');

      await joinCall(id);
      await doctorDoes(id, '/identity');
      const confirmedAt = (await rowOf(id)).identityConfirmedAt;
      await doctorDoes(id, '/identity');

      expect((await doctorSees(id)).isIdentityConfirmed).toBe(true);
      expect((await rowOf(id)).identityConfirmedAt).toEqual(confirmedAt);
      await expect(audited('video_visit.identity_confirmed', id)).resolves.toBe(1);
    });
  });

  describe('the outcome', () => {
    it('has no prescription before the identity is confirmed', async () => {
      const id = await startCall();
      const save = vi.spyOn(api.app.get(RecordsPort), 'saveConsultation');

      const refused = await asDoctor('post', id, '/outcome', OUTCOME);

      expect([refused.status, refused.body.code]).toEqual([409, 'IDENTITY_NOT_CONFIRMED']);
      expect(save).not.toHaveBeenCalled();
      // Notes alone are possible, for example to say why nothing was prescribed.
      await doctorDoes(id, '/outcome', { summary: 'Please come to the branch.' });
      await expect(read(id)).resolves.toMatchObject({ state: 'over', prescriptionId: null });
      expect(await inbox()).toMatchObject([{ title: 'Notes from your doctor' }]);
    });

    it('is in the records of the patient, who is told without health information', async () => {
      await prisma.deviceToken.create({
        data: { accountId: asha.accountId, deviceId: 'd', token: 'phone', platform: 'ANDROID' },
      });
      const id = await startCall();
      await doctorDoes(id, '/identity');

      const after = doctorVisitSchema.parse(await doctorDoes(id, '/outcome', OUTCOME));

      expect(after).toMatchObject({ state: 'over', isOutcomeSaved: true });
      expect(statusOf(id)).toBe('completed');
      const { visitId, prescriptionId } = await read(id);
      const prescription = await call('get', `prescriptions/${prescriptionId}`).expect(200);
      expect(prescription.body.items).toMatchObject([
        { medicineName: 'Paracetamol 650 mg', durationDays: 3, refillable: false },
      ]);
      const visit = await call('get', `visits/${visitId}`).expect(200);
      expect(visit.body).toMatchObject({
        type: 'teleconsultation',
        summary: 'Rest for two days.',
      });
      expect(await inbox()).toMatchObject([
        { title: 'New prescription', deepLink: `/prescription?id=${prescriptionId}` },
      ]);
      await vi.waitFor(() => expect(push.sent).toHaveLength(1), WAIT);
      expect(JSON.stringify(push.sent)).not.toMatch(/paracetamol|rest for/i);
      // The call is over for both.
      expect((await refusal(askToJoin(id))).code).toBe('VISIT_OVER');
      await expect(doctorIsRefused(id, '/outcome', OUTCOME)).resolves.toBe('OUTCOME_SAVED');
      await noShows.check(id);
      expect(statusOf(id)).toBe('completed');
    });

    it('is saved once when an answer gets lost', async () => {
      const id = await startCall();
      await doctorDoes(id, '/identity');
      const prescriptions = async () =>
        (await api.app.get(RecordsPort).listPrescriptions(asha.hisPatientId)).length;
      const before = await prescriptions();
      vi.spyOn(scheduling, 'completeAppointment').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'No answer'),
      );
      expect((await asDoctor('post', id, '/outcome', OUTCOME)).status).toBe(503);
      await expect(inbox()).resolves.toEqual([]);

      await doctorDoes(id, '/outcome', OUTCOME);

      await expect(prescriptions()).resolves.toBe(before + 1);
      await expect(inbox()).resolves.toHaveLength(1);
    });

    it('can follow after the call, which ends by itself after 90 minutes', async () => {
      const id = await startCall();
      await doctorDoes(id, '/identity');
      const roomId = (await rowOf(id)).roomId!;
      await passTo(id, -60 * MINUTE);
      await follower.followAll();
      expect(statusOf(id)).toBe('booked');
      await passTo(id, -90 * MINUTE);

      await follower.followAll();

      expect(statusOf(id)).toBe('completed');
      const token = { roomId, participantId: 'x', role: 'doctor' as const, displayName: 'x' };
      await expect(
        video.createJoinToken({ ...token, expiresAt: new Date().toISOString() }),
      ).rejects.toThrow('ended');
      await doctorDoes(id, '/outcome', OUTCOME);
      expect((await read(id)).prescriptionId).not.toBeNull();
    });

    it.each([
      ['no notes', { summary: ' ' }],
      ['a medicine without a dose', { summary: 'x', medicines: [{ medicineName: 'y' }] }],
      ['unknown fields', { ...OUTCOME, diagnosis: 'x' }],
    ])('is refused with %s', async (_what, body) => {
      const id = await startCall();
      expect((await asDoctor('post', id, '/outcome', body)).status).toBe(400);
    });
  });

  it('follows a move by the hospital, and visits that were booked outside the app', async () => {
    const id = await addVisit(MINUTE);
    const startsAt = new Date(Date.now() + DAY_MS).toISOString();
    scheduling.simulateHospitalMove(id, { startsAt, endsAt: startsAt });
    const elsewhere = randomUUID();
    const booked = { ...hisAppointments.get(id)!, hospitalChange: undefined };
    hisAppointments.set(elsewhere, { ...booked, appointmentId: elsewhere });

    await follower.followAll();
    await api.app.get(HospitalChangeService).sync();
    await follower.followAll();

    for (const appointmentId of [id, elsewhere]) {
      await expect(rowOf(appointmentId)).resolves.toMatchObject({
        startsAt: new Date(startsAt),
        closedAt: null,
        doctorLinkSentAt: expect.any(Date),
      });
      await expect(doctorSees(appointmentId)).resolves.toMatchObject({ state: 'early' });
    }
    await expect(prisma.videoVisit.count({ where: { closedAt: null } })).resolves.toBe(2);
  });

  describe('the page of the doctor', () => {
    const pages: Awaited<ReturnType<typeof openDoctorPage>>[] = [];
    afterEach(() => pages.splice(0).forEach((page) => page.close()));

    async function openPage(id: string) {
      if (!doctorLinks.has(id)) await follower.follow(await rowOf(id));
      const page = await openDoctorPage(api.app, `#${doctorLinks.get(id)!.split('#')[1]}`);
      pages.push(page);
      await page.until(() => expect(page.text('patient-name')).toBe('Asha Kumari'));
      return page;
    }

    it('may load nothing from elsewhere, and never leaks the key', async () => {
      const page = await openPage(await addVisit(0));

      const policy = page.headers.get('content-security-policy');
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("frame-ancestors 'none'");
      expect(policy).not.toContain('unsafe');
      expect(page.headers.get('referrer-policy')).toBe('no-referrer');
      expect(page.headers.get('cache-control')).toBe('no-store');
      // Also not in the address bar, and with it the history.
      expect(page.window.location.hash).toBe('');
      expect(page.requests).toHaveLength(1);
      expect(page.requests[0]).toMatch(/^GET \/v1\/doctor-visits\/[\da-f-]{36}$/);
      const { port } = page.window.location;
      for (const [file, type] of [
        ['page.js', 'text/javascript'],
        ['page.css', 'text/css'],
      ]) {
        const answer = await fetch(`http://localhost:${port}/doctor-visit/${file}`);
        expect([answer.status, answer.headers.get('content-type')]).toEqual([
          200,
          `${type}; charset=utf-8`,
        ]);
      }
    });

    it('leads the doctor from the call to the saved prescription', async () => {
      const id = await addVisit(0);
      const page = await openPage(id);
      expect(page.text('patient-id')).toBe(asha.hisPatientId);
      expect(page.get('prescription').disabled).toBe(true);

      page.press('join');
      await page.until(() => expect(page.callTab.location.replace).toHaveBeenCalled());
      expect(page.callTab.opener).toBeNull();
      // The patient is not there yet.
      page.press('confirm');
      await page.until(() =>
        expect(page.text('message')).toMatch(/you and the patient have joined/),
      );
      expect(page.get('prescription').disabled).toBe(true);

      await joinCall(id);
      page.press('confirm');
      await page.until(() => expect(page.get('prescription').disabled).toBe(false));

      // Spaces are no notes.
      page.fill(page.get('summary'), '   ');
      page.submit();
      expect(page.isShown('review')).toBe(false);
      page.fill(page.get('summary'), 'Rest <b>for</b> two days.');
      page.press('add');
      const medicine = page.get('medicines').firstElementChild!;
      const field = (name: string) => medicine.querySelector<HTMLInputElement>(`[name=${name}]`)!;
      page.submit();
      expect(page.isShown('review')).toBe(false);
      page.fill(field('medicineName'), 'Paracetamol 650 mg');
      page.fill(field('ingredients'), 'Paracetamol, ');
      page.fill(field('dose'), '1 tablet');
      page.fill(field('frequency'), 'Twice a day');
      page.fill(field('durationDays'), '3');
      field('timing').checked = true;
      page.submit();

      expect(page.text('review-summary')).toBe('Rest <b>for</b> two days.');
      expect(page.text('review-medicines')).toBe(
        'Paracetamol 650 mg · 1 tablet · Twice a day · morning · for 3 days · contains Paracetamol',
      );
      expect(statusOf(id)).toBe('booked');
      const save = vi.spyOn(api.app.get(RecordsPort), 'saveConsultation');
      page.press('save');
      await page.until(() => expect(page.text('message')).toMatch(/^Saved/));

      expect(save.mock.calls[0]![0].medicines).toMatchObject([
        { ingredients: ['Paracetamol'], timing: ['morning'], refillable: false },
      ]);
      expect(page.isShown('outcome')).toBe(false);
      expect(page.get('summary').value).toBe('');
      const { visitId, prescriptionId } = await read(id);
      const visit = await call('get', `visits/${visitId}`).expect(200);
      expect(visit.body.summary).toBe('Rest <b>for</b> two days.');
      const prescription = await call('get', `prescriptions/${prescriptionId}`).expect(200);
      expect(prescription.body.items).toMatchObject([
        { medicineName: 'Paracetamol 650 mg', dose: '1 tablet', durationDays: 3 },
      ]);
    });

    it('keeps what was written when saving fails, and can repeat it', async () => {
      const id = await startCall();
      const page = await openPage(id);
      vi.spyOn(scheduling, 'completeAppointment').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'No answer'),
      );
      page.fill(page.get('summary'), 'Rest.');
      page.submit();
      page.press('save');
      await page.until(() => expect(page.text('message')).toMatch(/try again/));
      expect(page.text('review-summary')).toBe('Rest.');

      page.press('save');
      await page.until(() => expect(page.text('message')).toMatch(/^Saved/));
      await expect(read(id)).resolves.toMatchObject({ state: 'over', prescriptionId: null });
    });

    it('says who is there for a family member', async () => {
      const { profileId, accountId } = asha;
      const holder = { accountId: ravi.accountId, profileId, relationship: 'SPOUSE' as const };
      await prisma.profileLink.create({ data: holder });
      const id = await startCall();
      await prisma.videoVisit.updateMany({
        where: { appointmentId: id, joinedAccountId: accountId },
        data: { joinedAccountId: ravi.accountId },
      });
      const page = await openPage(id);
      expect(page.text('holder-name')).toMatch(/, for their spouse$/);
    });

    it('does not open the call too early, nor offers notes for one that was cancelled', async () => {
      const early = await openPage(await addVisit(DAY_MS));
      expect(early.text('call-text')).toMatch(/^You can open the call from/);
      expect(early.get('join').disabled).toBe(true);
      expect(early.isShown('outcome')).toBe(false);

      const id = await addVisit(0);
      await follower.follow(await rowOf(id));
      hisAppointments.set(id, { ...hisAppointments.get(id)!, status: 'cancelled' });
      const cancelled = await openPage(id);
      expect(cancelled.text('call-text')).toMatch(/was cancelled/);
      expect([cancelled.isShown('join'), cancelled.isShown('outcome')]).toEqual([false, false]);
    });

    it('still takes the notes after the call', async () => {
      const id = await startCall();
      await passTo(id, -60 * MINUTE);
      const page = await openPage(id);
      expect([page.isShown('join'), page.isShown('outcome')]).toEqual([false, true]);
    });

    it.each(['', '#nonsense', `#${randomUUID()}.wrong`])(
      'shows nothing with the link %j',
      async (hash) => {
        const page = await openDoctorPage(api.app, hash);
        pages.push(page);
        await page.until(() => expect(page.text('message')).toMatch(/^This link does not work/));
        expect([page.isShown('visit'), page.isShown('retry')]).toEqual([false, false]);
      },
    );
  });
});
