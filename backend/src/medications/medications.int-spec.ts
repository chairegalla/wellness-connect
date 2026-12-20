import { randomUUID } from 'node:crypto';
import {
  allergyMatchSchema,
  doseListSchema,
  doseSyncSchema,
  medicationListSchema,
  medicationSchema,
  prescriptionImportSchema,
  type Dose,
  type MedicationUpdate,
  type NewMedication,
  type PrescriptionImportRequest,
} from '@wellness/contracts';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_MS, indianDate, startOfIndianDay } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import { PortError } from '../integrations/ports/common.js';
import { PharmacyPort } from '../integrations/ports/pharmacy.port.js';
import { RecordsPort } from '../integrations/ports/records.port.js';
import { TestApi } from '../testing/test-api.js';
import { MedicationsModule } from './medications.module.js';

const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const VENKAT = { mobile: '+919000000002', dateOfBirth: '1983-11-02' };
const MINUTE = 60_000;

type Person = { accessToken: string; accountId: string; profileId: string };

describe('medications', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let lakshmi: Person;
  let venkat: Person;

  beforeAll(async () => {
    api = await TestApi.start([MedicationsModule]);
    prisma = api.prisma;
  }, 180_000);

  beforeEach(async () => {
    await api.reset();
    lakshmi = await join(LAKSHMI);
    venkat = await join(VENKAT);
  });

  afterEach(() => vi.restoreAllMocks());
  afterAll(() => api?.stop());

  async function join(person: { mobile: string; dateOfBirth: string }): Promise<Person> {
    const { accessToken, accountId, profile } = await api.register(person);
    return { accessToken, accountId, profileId: profile.id };
  }

  const call = (
    { accessToken, profileId }: Person,
    method: 'get' | 'post' | 'patch' | 'delete',
    path = '',
    body?: object,
  ) => api.call(method, `medications${path}`, body, accessToken, profileId);

  const day = (offset: number) => indianDate(Date.now() + offset * DAY_MS);
  const newMedicine = (changes: Partial<NewMedication> = {}): NewMedication => ({
    id: randomUUID(),
    name: 'Crocin 650',
    dosage: '1 tablet',
    frequency: 'Twice a day',
    doseTimes: ['20:00', '08:00', '20:00'],
    startDate: day(0),
    ...changes,
  });
  const add = (person: Person, changes: Partial<NewMedication> = {}) =>
    call(person, 'post', '', newMedicine(changes));
  const added = async (changes: Partial<NewMedication> = {}) =>
    medicationSchema.parse((await add(lakshmi, changes).expect(201)).body);
  const list = async (person: Person) =>
    medicationListSchema.parse((await call(person, 'get').expect(200)).body);
  const update = (person: Person, id: string, changes: MedicationUpdate) =>
    call(person, 'patch', `/${id}`, changes);
  const setAllergies = (...allergies: string[]) =>
    prisma.profile.update({ where: { id: lakshmi.profileId }, data: { allergies } });
  /** Links Venkat's account to Lakshmi's profile, and returns him as a user of that profile. */
  async function linkVenkat(): Promise<Person> {
    const { accountId } = venkat;
    const { profileId } = lakshmi;
    await prisma.profileLink.create({ data: { accountId, profileId, relationship: 'SPOUSE' } });
    return { ...venkat, profileId };
  }
  const audited = async () =>
    (
      await prisma.auditLog.findMany({
        where: { entityType: 'medication', profileId: lakshmi.profileId },
        orderBy: { id: 'asc' },
      })
    ).map(({ action }) => action);

  describe('the list', () => {
    it('adds, changes and removes a medicine', async () => {
      const medicine = await added({ endDate: day(4), instructions: 'After food' });
      expect(medicine).toMatchObject({
        name: 'Crocin 650',
        doseTimes: ['08:00', '20:00'],
        startDate: day(0),
        endDate: day(4),
        status: 'active',
        source: 'manual',
        prescriptionId: null,
        unitsRemaining: null,
        allergyConfirmed: false,
      });
      await expect(list(lakshmi)).resolves.toEqual([medicine]);

      const changes = { dosage: 'Half a tablet', doseTimes: ['09:30'], endDate: null };
      const { body } = await update(lakshmi, medicine.id, changes).expect(200);
      expect(body).toEqual({ ...medicine, ...changes });
      await expect(list(lakshmi)).resolves.toEqual([body]);

      await call(lakshmi, 'delete', `/${medicine.id}`).expect(204);
      await expect(list(lakshmi)).resolves.toEqual([]);
      // The answer may have been lost.
      await call(lakshmi, 'delete', `/${medicine.id}`).expect(204);
      await update(lakshmi, medicine.id, changes).expect(404);
      await expect(audited()).resolves.toEqual([
        'medication.added',
        'medication.updated',
        'medication.removed',
      ]);
    });

    it('adds a medicine once when the request is repeated', async () => {
      const body = newMedicine({ id: randomUUID().toUpperCase() });

      const answers = await Promise.all([1, 2].map(() => call(lakshmi, 'post', '', body)));

      expect(answers.map(({ status }) => status)).toEqual([201, 201]);
      expect(answers[0]!.body).toEqual(answers[1]!.body);
      await expect(list(lakshmi)).resolves.toHaveLength(1);
      await expect(audited()).resolves.toEqual(['medication.added']);
      const other = await call(venkat, 'post', '', body).expect(409);
      expect(other.body.code).toBe('MEDICATION_ID_USED');
      await expect(list(venkat)).resolves.toEqual([]);
    });

    it('says which medicines are active today in India', async () => {
      await added({ startDate: day(-3), endDate: day(-1) });
      await added({ startDate: day(-3), endDate: day(0) });
      await added({ startDate: day(1) });
      expect((await list(lakshmi)).map(({ status }) => status)).toEqual([
        'ended',
        'active',
        'upcoming',
      ]);
    });

    it.each([
      [{ doseTimes: ['24:00'] }, 'doseTimes.0'],
      [{ name: ' ' }, 'name'],
      [{ startDate: '2026-02-30' }, 'startDate'],
      [{ startDate: '2026-12-10', endDate: '2026-12-09' }, 'endDate'],
      [{ unitsPerDose: 0 }, 'unitsPerDose'],
      [{ unitsRemaining: -1 }, 'unitsRemaining'],
      [{ profileId: 'x' } as object, 'profileId'],
    ])('refuses %j', async (changes, field) => {
      const { body } = await add(lakshmi, changes).expect(400);
      expect(body).toMatchObject({ code: 'INVALID_REQUEST', fields: [field] });
    });

    it('refuses an end before the start when only one of them changes', async () => {
      const { id } = await added({ startDate: '2026-12-10', endDate: '2026-12-20' });
      for (const changes of [{ endDate: '2026-12-09' }, { startDate: '2026-12-21' }]) {
        const { body } = await update(lakshmi, id, changes).expect(400);
        expect(body.fields).toEqual(['endDate']);
      }

      // Each would be fine alone, but not both.
      const answers = await Promise.all([
        update(lakshmi, id, { startDate: '2026-12-15' }),
        update(lakshmi, id, { endDate: '2026-12-12' }),
      ]);

      expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
    });

    it('is the same for every linked account, and closed to others', async () => {
      const medicine = await added();

      const first = await update(venkat, medicine.id, { dosage: 'x' }).expect(404);
      const unknown = await update(venkat, randomUUID(), { dosage: 'x' }).expect(404);
      expect(first.body).toEqual(unknown.body);
      await call(venkat, 'delete', `/${medicine.id}`).expect(404);
      await call(venkat, 'delete', '/not-an-id').expect(404);
      await call({ ...venkat, profileId: lakshmi.profileId }, 'get').expect(403);
      await api.call('get', 'medications').expect(401);

      const spouse = await linkVenkat();
      await expect(list(spouse)).resolves.toEqual([medicine]);
      const { headers } = await call(spouse, 'get');
      expect(headers['cache-control']).toBe('no-store');
    });
  });

  describe('allergies', () => {
    it('warns before saving, and saves once the patient confirms', async () => {
      await setAllergies('Dust', 'paraCETAMOL');
      const medicine = newMedicine({ name: 'PARACETAMOL 500' });

      const { body } = await call(lakshmi, 'post', '', medicine).expect(409);

      expect(body.code).toBe('ALLERGY_MATCH');
      expect(allergyMatchSchema.parse(body).matches).toEqual([
        { name: 'PARACETAMOL 500', allergies: ['paraCETAMOL'] },
      ]);
      await expect(list(lakshmi)).resolves.toEqual([]);
      const confirmed = { ...medicine, confirmAllergyMatch: true };
      const saved = await call(lakshmi, 'post', '', confirmed).expect(201);
      expect(saved.body.allergyConfirmed).toBe(true);
    });

    it('finds the ingredient behind a brand name in the catalog', async () => {
      await setAllergies('AMOXICILLIN');
      const pharmacy = api.app.get(PharmacyPort);
      const [real] = await pharmacy.searchCatalog('Amoxicillin', 'BR-AMP');
      const genericName = 'Amoxicillin + Clavulanate';
      const search = vi
        .spyOn(pharmacy, 'searchCatalog')
        .mockResolvedValue([{ ...real!, name: 'Augmentin 625 Duo', genericName }]);

      await add(lakshmi, { name: 'augmentin 625' }).expect(409);
      await add(lakshmi, { name: 'Another thing' }).expect(201);

      expect(search).toHaveBeenCalledWith('augmentin', expect.any(String));
    });

    it('does not save a medicine that could not be checked', async () => {
      await setAllergies('Aspirin');
      vi.spyOn(api.app.get(PharmacyPort), 'searchCatalog').mockRejectedValue(
        new PortError('UNAVAILABLE', 'Down'),
      );
      await add(lakshmi).expect(503);
      await expect(list(lakshmi)).resolves.toEqual([]);

      // There is nothing to check without allergies.
      await setAllergies();
      await add(lakshmi).expect(201);
    });

    it('checks again when the name changes, but not for anything else', async () => {
      const { id } = await added({ name: 'Cetirizine' });
      await setAllergies('Cetirizine', 'Metformin');

      await update(lakshmi, id, { name: 'Cetirizine', dosage: '2 tablets' }).expect(200);
      await update(lakshmi, id, { name: 'Metformin 500' }).expect(409);
      expect((await list(lakshmi))[0]!.name).toBe('Cetirizine');

      const changes = { name: 'Metformin 500', confirmAllergyMatch: true };
      const { body } = await update(lakshmi, id, changes).expect(200);
      expect(body).toMatchObject({ name: 'Metformin 500', allergyConfirmed: true });
      const other = await update(lakshmi, id, { name: 'Vitamin C' }).expect(200);
      expect(other.body.allergyConfirmed).toBe(false);
    });
  });

  describe('adding from a prescription', () => {
    const addFrom = (person: Person, body: PrescriptionImportRequest) =>
      call(person, 'post', '/from-prescription', body);
    const RX = { prescriptionId: 'RX-5001' };

    it('adds each medicine with its dosage, frequency, duration and times', async () => {
      const { issuedAt } = (await api.app.get(RecordsPort).getPrescription('RX-5001'))!;
      const start = Date.parse(issuedAt);

      const { body } = await addFrom(lakshmi, RX).expect(200);

      const { medications, ended } = prescriptionImportSchema.parse(body);
      expect(ended).toEqual([]);
      const course = {
        startDate: indianDate(start),
        endDate: indianDate(start + 89 * DAY_MS),
        status: 'active',
        source: 'prescription',
        prescriptionId: 'RX-5001',
        dosage: '1 tablet',
      };
      expect(medications).toMatchObject([
        {
          ...course,
          name: 'Metformin 500 mg',
          frequency: 'Twice a day',
          doseTimes: ['08:00', '21:00'],
          instructions: 'After meals',
        },
        { ...course, name: 'Atorvastatin 10 mg', frequency: 'Once a day', doseTimes: ['21:00'] },
      ]);
      await expect(list(lakshmi)).resolves.toHaveLength(2);
    });

    it('adds them once, also when tapped twice, and again after a removal', async () => {
      const answers = await Promise.all([addFrom(lakshmi, RX), addFrom(lakshmi, RX)]);
      expect(answers.map(({ status }) => status)).toEqual([200, 200]);
      const medicines = await list(lakshmi);
      expect(medicines).toHaveLength(2);
      const idOf = (name: string) => medicines.find((medicine) => medicine.name === name)!.id;

      // A medicine that the patient has renamed is still the same one.
      await update(lakshmi, idOf('Atorvastatin 10 mg'), { name: 'My statin' }).expect(200);
      await call(lakshmi, 'delete', `/${idOf('Metformin 500 mg')}`).expect(204);
      const { body } = await addFrom(lakshmi, RX).expect(200);

      const names = prescriptionImportSchema.parse(body).medications.map(({ name }) => name);
      expect(names.sort()).toEqual(['Metformin 500 mg', 'My statin']);
      await expect(list(lakshmi)).resolves.toHaveLength(2);
    });

    it('warns about the one that matches an allergy, and adds none until confirmed', async () => {
      await setAllergies('metformin');

      const { body } = await addFrom(lakshmi, RX).expect(409);
      expect(allergyMatchSchema.parse(body).matches).toEqual([
        { name: 'Metformin 500 mg', allergies: ['metformin'] },
      ]);
      await expect(list(lakshmi)).resolves.toEqual([]);

      const saved = await addFrom(lakshmi, { ...RX, confirmAllergyMatch: true }).expect(200);
      const { medications } = prescriptionImportSchema.parse(saved.body);
      expect(medications.map(({ allergyConfirmed }) => allergyConfirmed)).toEqual([true, false]);
      // They are on the list, so there is nothing left to confirm.
      await addFrom(lakshmi, RX).expect(200);
    });

    it('leaves out what is over, and refuses when everything is', async () => {
      const { body } = await addFrom(lakshmi, { prescriptionId: 'RX-5002' }).expect(409);
      expect(body.code).toBe('PRESCRIPTION_ENDED');

      const records = api.app.get(RecordsPort);
      const old = (await records.getPrescription('RX-5002'))!;
      const [first, second] = old.items;
      vi.spyOn(records, 'getPrescription').mockResolvedValue({
        ...old,
        items: [first!, { ...second!, durationDays: undefined }],
      });
      const mixed = await addFrom(lakshmi, { prescriptionId: 'RX-5002' }).expect(200);
      const { medications, ended } = prescriptionImportSchema.parse(mixed.body);
      expect(ended).toEqual(['Paracetamol 650 mg']);
      expect(medications).toMatchObject([{ name: 'Cetirizine 10 mg', endDate: null }]);
    });

    it("does not touch or reveal someone else's prescription", async () => {
      const theirs = await addFrom(venkat, RX).expect(404);
      const unknown = await addFrom(venkat, { prescriptionId: 'NONE' }).expect(404);
      expect(theirs.body).toEqual(unknown.body);
      await expect(list(venkat)).resolves.toEqual([]);
    });
  });

  describe('doses', () => {
    const at = (minutesAgo: number) => {
      const minute = Math.floor(Date.now() / MINUTE) * MINUTE;
      return new Date(minute - minutesAgo * MINUTE).toISOString();
    };
    /** Later than everything the test did before. The API never saves a time in the future. */
    const soon = () => new Date(Date.now() + 5_000).toISOString();
    const dose = (medicationId: string, changes: Partial<Dose> = {}): Dose => ({
      medicationId,
      scheduledAt: at(60),
      status: 'taken',
      recordedAt: at(55),
      ...changes,
    });
    const send = (person: Person, doses: Dose[]) => call(person, 'post', '/doses', { doses });
    const sync = async (person: Person, doses: Dose[]) =>
      doseSyncSchema.parse((await send(person, doses).expect(200)).body);
    const listDoses = async (person: Person) =>
      doseListSchema.parse((await call(person, 'get', '/doses').expect(200)).body);

    it('are saved once, however often the batch is sent', async () => {
      const { id } = await added();
      const doses = [dose(id), dose(id, { scheduledAt: at(600), status: 'skipped' })];

      const first = await sync(lakshmi, doses);
      const [second, third] = await Promise.all([sync(lakshmi, doses), sync(lakshmi, doses)]);

      expect(first).toEqual({ doses, rejected: [] });
      expect(second).toEqual(first);
      expect(third).toEqual(first);
      await expect(listDoses(lakshmi)).resolves.toEqual([doses[1], doses[0]]);
    });

    it('count once when two linked accounts log the same dose at the same moment', async () => {
      const spouse = await linkVenkat();
      const { id } = await added({ unitsPerDose: 0.5, unitsRemaining: 10 });
      // Their reminders are seconds apart.
      const later = new Date(Date.parse(at(60)) + 20_000).toISOString();
      const recordedAt = soon();

      await Promise.all([
        sync(lakshmi, [dose(id, { recordedAt })]),
        sync(spouse, [dose(id, { scheduledAt: later, recordedAt })]),
      ]);

      await expect(listDoses(spouse)).resolves.toHaveLength(1);
      expect((await list(lakshmi))[0]!.unitsRemaining).toBe(9.5);
    });

    it.each([true, false])('keep "taken" over "skipped" (taken first: %s)', async (takenFirst) => {
      const spouse = await linkVenkat();
      const { id } = await added();
      const taken = dose(id, { recordedAt: at(50) });
      const skipped = dose(id, { status: 'skipped', recordedAt: at(40) });
      const missed = dose(id, { status: 'missed', recordedAt: at(30) });

      const steps = [() => sync(lakshmi, [taken]), () => sync(spouse, [skipped, missed])];
      if (!takenFirst) steps.reverse();
      await steps[0]!();
      const { doses } = await steps[1]!();

      expect(doses).toEqual([taken]);
      await expect(listDoses(lakshmi)).resolves.toEqual([taken]);
    });

    it('of medicines that are not on this profile are refused, and the others saved', async () => {
      const mine = await added();
      const { body } = await add(venkat).expect(201);
      const theirs = dose(body.id);
      const unknown = dose(randomUUID());
      const ahead = dose(mine.id, { scheduledAt: at(-2 * 24 * 60) });

      const result = await sync(lakshmi, [theirs, dose(mine.id), unknown, ahead]);

      expect(result.doses).toEqual([dose(mine.id)]);
      expect(result.rejected.map(({ medicationId, reason }) => [medicationId, reason])).toEqual([
        [theirs.medicationId, 'medication-not-found'],
        [unknown.medicationId, 'medication-not-found'],
        [mine.id, 'too-far-ahead'],
      ]);
      await expect(listDoses(venkat)).resolves.toEqual([]);
      await expect(prisma.doseLog.count()).resolves.toBe(1);
    });

    it('are still accepted for a medicine removed while the phone was offline', async () => {
      const { id } = await added();
      await call(lakshmi, 'delete', `/${id}`).expect(204);

      expect((await sync(lakshmi, [dose(id)])).doses).toHaveLength(1);

      await expect(prisma.doseLog.count()).resolves.toBe(1);
      await expect(listDoses(lakshmi)).resolves.toEqual([]);
    });

    it('reduce the supply, except those from before it was counted, down to zero', async () => {
      const { id } = await added({ unitsPerDose: 2, unitsRemaining: 3 });
      const leftAfter = async (changes: Partial<Dose>) => {
        await sync(lakshmi, [dose(id, changes)]);
        return (await list(lakshmi))[0]!.unitsRemaining;
      };

      expect(await leftAfter({ scheduledAt: at(600), recordedAt: at(599) })).toBe(3);
      expect(await leftAfter({ status: 'skipped' })).toBe(3);
      expect(await leftAfter({ recordedAt: soon() })).toBe(1);
      expect(await leftAfter({ recordedAt: soon() })).toBe(1);
      expect(await leftAfter({ scheduledAt: at(5), recordedAt: soon() })).toBe(0);

      const { body } = await update(lakshmi, id, { unitsRemaining: 30 }).expect(200);
      expect(body.unitsRemaining).toBe(30);
    });

    it('never have a time in the future, whatever the phone says', async () => {
      const { id } = await added();
      const { doses } = await sync(lakshmi, [dose(id, { recordedAt: '2099-01-01T00:00:00Z' })]);
      expect(Date.parse(doses[0]!.recordedAt)).toBeLessThanOrEqual(Date.now());
    });

    it('are listed for the last 30 days', async () => {
      const { id } = await added();
      const firstDay = startOfIndianDay(Date.now()) - 29 * DAY_MS;
      const scheduled = (time: number) => dose(id, { scheduledAt: new Date(time).toISOString() });
      await sync(lakshmi, [scheduled(firstDay), scheduled(firstDay - MINUTE)]);

      const doses = await listDoses(lakshmi);

      expect(doses.map(({ scheduledAt }) => Date.parse(scheduledAt))).toEqual([firstDay]);
    });

    it('come in batches of 1 to 200, with known fields only', async () => {
      const { id } = await added();
      const many = Array.from({ length: 201 }, (_item, index) =>
        dose(id, { scheduledAt: at(index * 60) }),
      );
      await send(lakshmi, many).expect(400);
      await send(lakshmi, []).expect(400);
      await send(lakshmi, [{ ...dose(id), note: 'x' } as Dose]).expect(400);

      expect((await sync(lakshmi, many.slice(0, 200))).doses).toHaveLength(200);
    });
  });
});
