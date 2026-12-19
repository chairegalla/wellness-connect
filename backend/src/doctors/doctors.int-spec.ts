import type { DoctorProfile, DoctorSearch, DoctorSearchResult } from '@wellness/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BranchesModule } from '../branches/branches.module.js';
import { PortError } from '../integrations/ports/common.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { TestApi } from '../testing/test-api.js';
import { DoctorDirectoryService } from './doctor-directory.service.js';
import { DoctorsModule } from './doctors.module.js';

const DAY_MS = 24 * 60 * 60_000;

describe('doctor directory', () => {
  let api: TestApi;
  let scheduling: SchedulingPort;
  let token: string;

  beforeAll(async () => {
    api = await TestApi.start([BranchesModule, DoctorsModule]);
    scheduling = api.app.get(SchedulingPort);
    const person = { mobile: '+919444400001', dateOfBirth: '1990-01-15' };
    token = (await api.register(person)).accessToken;
  }, 180_000);

  afterEach(() => vi.restoreAllMocks());
  afterAll(() => api?.stop());

  async function search(body: DoctorSearch): Promise<DoctorSearchResult> {
    return (await api.call('post', 'doctors/search', body, token).expect(200)).body;
  }

  async function profile(doctorId: string): Promise<DoctorProfile> {
    return (await api.call('get', `doctors/${doctorId}`, undefined, token).expect(200)).body;
  }

  const idsOf = ({ doctors }: DoctorSearchResult) => doctors.map((item) => item.doctorId).sort();

  describe('search', () => {
    it('lists the cardiologists of all branches with what the result list shows', async () => {
      const result = await search({ text: 'cardiology' });

      expect(idsOf(result)).toEqual(['DR-004', 'DR-005', 'DR-006']);
      expect(result.suggestions).toEqual([]);
      const arjun = result.doctors.find((doctor) => doctor.doctorId === 'DR-004');
      expect(arjun).toMatchObject({
        name: 'Dr. Arjun Reddy',
        photoUrl: null,
        qualifications: ['MBBS', 'MD (General Medicine)', 'DM (Cardiology)'],
        branches: [
          { branchId: 'BR-AMP', name: 'Wellness Hospitals - Ameerpet', city: 'Hyderabad' },
          { branchId: 'BR-HTP', name: 'Wellness Hospitals - Hastinapuram', city: 'Hyderabad' },
        ],
      });
      expect(arjun!.nextSlot).toEqual((await profile('DR-004')).slots[0]);
    });

    it.each([
      ['a full name', 'Dr. Ananya Rao', ['DR-001']],
      ['part of a name, in any case', '  aNAn ', ['DR-001']],
      ['a surname two doctors share', 'rao', ['DR-001', 'DR-029']],
      ['words in another order', 'Reddy Arjun', ['DR-004']],
    ])('finds doctors by %s', async (_, text, expected) => {
      expect(idsOf(await search({ text }))).toEqual(expected);
    });

    it('finds doctors by symptom, with the most likely specialty first', async () => {
      const { doctors } = await search({ text: 'chest pain' });

      const specialties = doctors.map((doctor) => doctor.specialty);
      expect(doctors).toHaveLength(9);
      expect([...new Set(specialties)]).toEqual(['Cardiology', 'Pulmonology', 'General Medicine']);
    });

    it('lists every doctor without a text, the earliest free slot first', async () => {
      const { doctors, options } = await search({ text: ' ' });

      const starts = doctors.map((doctor) => Date.parse(doctor.nextSlot!.startsAt));
      expect(doctors).toHaveLength(30);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
      expect(options.specialties).toHaveLength(10);
      expect(options.languages).toEqual(['English', 'Hindi', 'Telugu', 'Urdu']);
    });

    it('still lists a doctor who is fully booked, last and without a slot', async () => {
      const listNextSlots = scheduling.listNextSlots.bind(scheduling);
      vi.spyOn(scheduling, 'listNextSlots').mockImplementation(async (query) =>
        (await listNextSlots(query)).filter((slot) => slot.doctorId !== 'DR-004'),
      );

      const { doctors } = await search({ text: 'cardiology' });

      expect(doctors).toHaveLength(3);
      expect(doctors[2]).toMatchObject({ doctorId: 'DR-004', nextSlot: null });
    });
  });

  describe('filters', () => {
    it('filters by branch, and shows the next slot there', async () => {
      const { doctors } = await search({ branchId: 'BR-HTP' });

      expect(doctors.map((doctor) => doctor.doctorId).sort()).toEqual([
        'DR-004',
        'DR-010',
        'DR-016',
        'DR-022',
        'DR-028',
      ]);
      expect(doctors.every((doctor) => doctor.nextSlot?.branchId === 'BR-HTP')).toBe(true);
    });

    it('filters by specialty', async () => {
      expect(idsOf(await search({ specialty: 'ENT' }))).toEqual(['DR-019', 'DR-020', 'DR-021']);
    });

    it('filters by consultation type, and shows the next slot of that type', async () => {
      const { doctors } = await search({ mode: 'video' });

      expect(doctors).toHaveLength(18);
      for (const doctor of doctors) {
        expect(doctor.fees.some((fee) => fee.mode === 'video')).toBe(true);
        expect(doctor.nextSlot?.mode).toBe('video');
      }
      expect((await search({ mode: 'in-person' })).doctors).toHaveLength(30);
    });

    it('filters by language', async () => {
      const { doctors } = await search({ language: 'Urdu' });

      expect(doctors).toHaveLength(10);
      expect(doctors.every((doctor) => doctor.languages.includes('Urdu'))).toBe(true);
    });

    it('filters by gender', async () => {
      const women = await search({ gender: 'female', text: 'cardiology' });
      const men = await search({ gender: 'male', text: 'cardiology' });

      expect(idsOf(women)).toEqual(['DR-005']);
      expect(idsOf(men)).toEqual(['DR-004', 'DR-006']);
    });

    it('filters by fee range, including both ends', async () => {
      // Fees in person: 500 and 600 rupees. By video: 400 and 480.
      const general = { specialty: 'General Medicine' };

      expect(idsOf(await search({ ...general, maxFeePaise: 40_000 }))).toEqual(['DR-003']);
      expect(idsOf(await search({ ...general, minFeePaise: 60_000 }))).toEqual([
        'DR-001',
        'DR-002',
      ]);
      expect(idsOf(await search({ ...general, minFeePaise: 49_000, maxFeePaise: 50_000 }))).toEqual(
        ['DR-003'],
      );
    });

    it('shows the next slot that can be had at the chosen fee', async () => {
      // Only the video consultation costs less than 500 rupees.
      const { doctors } = await search({ text: 'ananya', maxFeePaise: 49_999 });

      expect(doctors[0]?.nextSlot?.mode).toBe('video');
    });

    it('needs one fee to fit the branch, type and price together', async () => {
      // This doctor works at Begumpet and offers video, but the video fee is for Ameerpet.
      expect(idsOf(await search({ text: 'ananya', branchId: 'BR-BEG' }))).toEqual(['DR-001']);
      expect(idsOf(await search({ text: 'ananya', mode: 'video' }))).toEqual(['DR-001']);
      expect(idsOf(await search({ text: 'ananya', branchId: 'BR-BEG', mode: 'video' }))).toEqual(
        [],
      );
    });

    it('combines the filters with the text', async () => {
      const result = await search({
        text: 'fever',
        branchId: 'BR-AMP',
        mode: 'video',
        language: 'Hindi',
        gender: 'female',
      });

      expect(idsOf(result)).toEqual(['DR-001']);
    });

    it.each([
      [{ mode: 'phone' }, ['mode']],
      [{ gender: 'x' }, ['gender']],
      [{ minFeePaise: 2, maxFeePaise: 1 }, ['maxFeePaise']],
      [{ maxFeePaise: -1 }, ['maxFeePaise']],
      [{ text: 'x'.repeat(101) }, ['text']],
      [{ branch: 'BR-AMP' }, ['branch']],
    ])('refuses %j', async (body, fields) => {
      const { body: error } = await api.call('post', 'doctors/search', body, token).expect(400);

      expect(error).toMatchObject({ code: 'INVALID_REQUEST', fields });
    });
  });

  describe('suggestions when nobody is found', () => {
    it('suggests the specialty a misspelt word is close to, then related ones', async () => {
      const result = await search({ text: 'cardiolgy' });

      expect(result.doctors).toEqual([]);
      expect(result.suggestions).toEqual([
        { specialty: 'Cardiology', doctorCount: 3 },
        { specialty: 'General Medicine', doctorCount: 3 },
        { specialty: 'Pulmonology', doctorCount: 3 },
      ]);
    });

    it('suggests related specialties that have doctors with the same filters', async () => {
      // No cardiologist at Begumpet, and no lung specialist either.
      const filters = { branchId: 'BR-BEG' };
      const result = await search({ text: 'cardiology', ...filters });

      expect(result.doctors).toEqual([]);
      expect(result.suggestionsFitFilters).toBe(true);
      expect(result.suggestions[0]).toEqual({ specialty: 'General Medicine', doctorCount: 2 });
      for (const { specialty, doctorCount } of result.suggestions) {
        expect((await search({ specialty, ...filters })).doctors).toHaveLength(doctorCount);
      }
    });

    it('says so when only clearing the other filters would help', async () => {
      const result = await search({ specialty: 'ENT', maxFeePaise: 100 });

      expect(result.doctors).toEqual([]);
      expect(result.suggestionsFitFilters).toBe(false);
      expect(result.suggestions[0]).toEqual({ specialty: 'ENT', doctorCount: 3 });
    });

    it.each(['zzz', '!!!'])('suggests general medicine for "%s"', async (text) => {
      const { doctors, suggestions } = await search({ text });

      expect(doctors).toEqual([]);
      expect(suggestions[0]?.specialty).toBe('General Medicine');
    });
  });

  describe('profile', () => {
    it('shows the details, fees and free slots of the next 14 days', async () => {
      const doctor = await profile('DR-001');

      expect(doctor).toMatchObject({
        name: 'Dr. Ananya Rao',
        gender: 'female',
        experienceYears: 12,
        qualifications: ['MBBS', 'MD (General Medicine)'],
        languages: ['English', 'Hindi', 'Telugu'],
        fees: [
          { branchId: 'BR-AMP', mode: 'in-person', amountPaise: 60_000 },
          { branchId: 'BR-BEG', mode: 'in-person', amountPaise: 60_000 },
          { branchId: 'BR-AMP', mode: 'video', amountPaise: 48_000 },
        ],
      });
      expect(doctor.branches.map((branch) => branch.branchId)).toEqual(['BR-AMP', 'BR-BEG']);
      const starts = doctor.slots.map((slot) => Date.parse(slot.startsAt));
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
      expect(starts[0]).toBeGreaterThan(Date.now());
      // Every day but the two Sundays has slots, up to the 14th day.
      const days = new Set(doctor.slots.map((slot) => slot.startsAt.slice(0, 10)));
      expect(days.size).toBe(12);
      expect(starts.at(-1)).toBeLessThan(Date.now() + 15 * DAY_MS);
    });

    it('asks for slots until the end of the 14th day in India', async () => {
      const listSlots = vi.spyOn(scheduling, 'listSlots');
      // 01:00 on 6 January in India, while it is still 5 January in UTC.
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-06T01:00:00+05:30'));

      await api.app.get(DoctorDirectoryService).profile('DR-001');

      const { from, to } = listSlots.mock.calls[0]![0];
      expect(Date.parse(from)).toBe(Date.parse('2027-01-06T01:00:00+05:30'));
      expect(Date.parse(to)).toBe(Date.parse('2027-01-21T00:00:00+05:30'));
    });

    it('leaves out a slot that someone else is holding', async () => {
      const [first, second] = (await profile('DR-002')).slots;
      const hold = await scheduling.holdSlot(first!.slotId, 'MRN-SOMEONE-ELSE');

      expect((await profile('DR-002')).slots[0]).toEqual(second);
      const { doctors } = await search({ text: 'Vikram Shetty' });
      expect(doctors[0]?.nextSlot).toEqual(second);

      await scheduling.releaseHold(hold.holdId);
    });

    it('answers 404 for an unknown doctor', async () => {
      const { body } = await api.call('get', 'doctors/DR-999', undefined, token).expect(404);

      expect(body.code).toBe('DOCTOR_NOT_FOUND');
    });
  });

  it('lists the branches with address, phone, map location and departments', async () => {
    const { body } = await api.call('get', 'branches').expect(200);

    expect(body).toHaveLength(7);
    expect(body.find((branch: { branchId: string }) => branch.branchId === 'BR-HTP')).toEqual({
      branchId: 'BR-HTP',
      name: 'Wellness Hospitals - Hastinapuram',
      city: 'Hyderabad',
      address:
        'State Highway 19, opposite the RTC Bus Stop, Hastinapuram, Hyderabad, Telangana 500070',
      phone: '+914000000300',
      emergencyPhone: '+914000000308',
      mapLocation: null,
      departments: [
        'Cardiology',
        'Dermatology',
        'Endocrinology',
        'Obstetrics and Gynaecology',
        'Pulmonology',
      ],
    });
  });

  it('needs sign-in for doctors', async () => {
    await api.call('post', 'doctors/search', {}).expect(401);
    await api.call('get', 'doctors/DR-001').expect(401);
  });

  it('says that the hospital system is not available', async () => {
    const down = new PortError('UNAVAILABLE', 'down');
    vi.spyOn(scheduling, 'listDoctors').mockRejectedValue(down);
    vi.spyOn(scheduling, 'getDoctor').mockRejectedValue(down);

    const found = await api.call('post', 'doctors/search', {}, token).expect(503);
    const opened = await api.call('get', 'doctors/DR-001', undefined, token).expect(503);

    expect([found.body.code, opened.body.code]).toEqual(Array(2).fill('HOSPITAL_UNAVAILABLE'));
  });
});
