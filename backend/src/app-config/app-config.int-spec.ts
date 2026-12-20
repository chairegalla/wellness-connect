import { randomUUID } from 'node:crypto';
import { appConfigSchema, type DoctorProfile, type DoctorSearchResult } from '@wellness/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { BranchesModule } from '../branches/branches.module.js';
import { DoctorsModule } from '../doctors/doctors.module.js';
import type { HisAppointment } from '../integrations/ports/scheduling.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { TestApi } from '../testing/test-api.js';
import { AppConfigService } from './app-config.service.js';

describe('what the app may do', () => {
  let api: TestApi;
  let config: AppConfigService;
  let token: string;
  let profileId: string;

  beforeAll(async () => {
    api = await TestApi.start([AppointmentsModule, BranchesModule, DoctorsModule]);
    config = api.app.get(AppConfigService);
    const person = { mobile: '+919444400031', dateOfBirth: '1990-01-15' };
    const { accessToken, profile } = await api.register(person);
    token = accessToken;
    profileId = profile.id;
  }, 180_000);
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => api?.stop());

  const turnOffVideo = () =>
    vi.spyOn(config, 'isOn').mockImplementation((feature) => feature !== 'telehealth');
  const pilotOnly = (...ids: string[]) =>
    vi.spyOn(config, 'isOpenBranch').mockImplementation((id) => ids.includes(id));

  const search = async (body: object = {}): Promise<DoctorSearchResult> =>
    (await api.call('post', 'doctors/search', body, token).expect(200)).body;
  const doctor = async (id: string): Promise<DoctorProfile> =>
    (await api.call('get', `doctors/${id}`, undefined, token).expect(200)).body;
  const book = ({ doctorId, branchId, mode, slotId }: Record<string, unknown>) => {
    const body = { doctorId, branchId, mode, slotId };
    return api.call('post', 'appointments', body, token, profileId);
  };

  it('is told to everyone, also without signing in', async () => {
    const { body, headers } = await api.call('get', 'app-config').expect(200);
    expect(appConfigSchema.parse(body)).toEqual(config.get());
    expect(headers['cache-control']).toBe('no-store');
  });

  it('no answer may be kept by a phone, whether it has data or an error', async () => {
    const found = await api.call('get', 'appointments', undefined, token, profileId).expect(200);
    const refused = await api.call('get', 'appointments').expect(401);
    const missing = await api.call('get', 'no-such-page').expect(404);
    for (const { headers } of [found, refused, missing]) {
      expect(headers['cache-control']).toBe('no-store');
    }
  });

  it('turning off video consultations hides them everywhere, and refuses them', async () => {
    const before = await doctor('DR-001');
    const video = before.slots.find(({ mode }) => mode === 'video')!;
    expect(before.fees.some(({ mode }) => mode === 'video')).toBe(true);

    turnOffVideo();

    const { doctors } = await search();
    expect(doctors.length).toBeGreaterThan(0);
    for (const { fees, nextSlot } of doctors) {
      expect(fees.every(({ mode }) => mode === 'in-person')).toBe(true);
      expect(nextSlot?.mode).not.toBe('video');
    }
    expect((await search({ mode: 'video' })).doctors).toEqual([]);
    const { slots } = await doctor('DR-001');
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.every(({ mode }) => mode === 'in-person')).toBe(true);
    const { body } = await book({ ...video, doctorId: 'DR-001' }).expect(409);
    expect(body).toMatchObject({ code: 'SLOT_TAKEN', nextSlots: [] });
  });

  it('shows no doctors, times or branches outside the pilot, and books none', async () => {
    const all = (await search()).doctors;
    const elsewhere = all.filter(({ branches }) =>
      branches.every(({ branchId }) => branchId !== 'BR-AMP'),
    );
    expect(elsewhere.length).toBeGreaterThan(0);
    const both = all.find(
      ({ branches }) =>
        branches.length > 1 && branches.some(({ branchId }) => branchId === 'BR-AMP'),
    )!;
    const otherSlot = (await doctor(both.doctorId)).slots.find(
      ({ branchId }) => branchId !== 'BR-AMP',
    )!;

    pilotOnly('BR-AMP');

    const { doctors } = await search();
    expect(doctors.length).toBeGreaterThan(0);
    for (const { branches, fees, nextSlot } of doctors) {
      expect(branches.map(({ branchId }) => branchId)).toEqual(['BR-AMP']);
      expect(fees.every(({ branchId }) => branchId === 'BR-AMP')).toBe(true);
      if (nextSlot) expect(nextSlot.branchId).toBe('BR-AMP');
    }
    expect((await search({ branchId: otherSlot.branchId })).doctors).toEqual([]);
    const path = `doctors/${elsewhere[0]!.doctorId}`;
    await api.call('get', path, undefined, token).expect(404);
    const { slots } = await doctor(both.doctorId);
    expect(slots.every(({ branchId }) => branchId === 'BR-AMP')).toBe(true);
    await book({ ...otherSlot, doctorId: both.doctorId }).expect(409);
    const branches = (await api.call('get', 'branches').expect(200)).body;
    expect(branches.map(({ branchId }: { branchId: string }) => branchId)).toEqual(['BR-AMP']);
  });

  it('still shows an appointment that was made before, with its doctor and branch', async () => {
    const { hisPatientId } = await api.prisma.profile.findUniqueOrThrow({
      where: { id: profileId },
    });
    const { appointments } = api.app.get(SchedulingPort) as unknown as {
      appointments: Map<string, HisAppointment>;
    };
    const startsAt = new Date(Date.now() + 86_400_000).toISOString();
    const appointmentId = randomUUID();
    appointments.set(appointmentId, {
      appointmentId,
      patientId: hisPatientId,
      doctorId: 'DR-001',
      branchId: 'BR-AMP',
      mode: 'video',
      startsAt,
      endsAt: startsAt,
      status: 'booked',
    });
    turnOffVideo();
    pilotOnly('BR-HTP');

    const { body } = await api.call('get', 'appointments', undefined, token, profileId).expect(200);

    expect(body.upcoming[0]).toMatchObject({
      doctor: { doctorId: 'DR-001' },
      branch: { branchId: 'BR-AMP' },
    });
  });
});
