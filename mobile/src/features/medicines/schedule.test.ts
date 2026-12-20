import type { Medication } from '@wellness/contracts';
import { nextPlan, missedDoses, remindersFor } from './planReminders';
import type { Plan } from './reminderStore';
import {
  adherenceOf,
  daysOfSupply,
  doseKey,
  doseTimesBetween,
  lowSupplyAt,
  statusByDose,
  type DoseStatus,
} from './schedule';

const at = (text: string) => Date.parse(`${text}:00+05:30`);
const NOW = at('2026-12-10T12:00');
const medicine = (changes: Partial<Medication> = {}): Medication => ({
  id: 'm',
  name: 'Metformin 500 mg',
  dosage: '1 tablet',
  frequency: 'Twice a day',
  doseTimes: ['08:00', '20:00'],
  instructions: null,
  startDate: '2026-12-01',
  endDate: null,
  status: 'active',
  source: 'manual',
  prescriptionId: null,
  unitsPerDose: null,
  unitsRemaining: null,
  allergyConfirmed: false,
  ...changes,
});
const plan = (changes: Partial<Plan> = {}): Plan => ({
  profileId: 'p',
  doseTimes: ['08:00', '20:00'],
  startDate: '2026-12-01',
  endDate: null,
  settledUntil: at('2026-12-08T12:00'),
  refillAt: null,
  ...changes,
});
const none = new Map<string, DoseStatus>();

describe('doses', () => {
  it('are due at Indian times from the first to the last day', () => {
    const course = medicine({ startDate: '2026-12-10', endDate: '2026-12-11' });
    expect(doseTimesBetween(course, at('2026-12-01T00:00'), at('2026-12-31T00:00'))).toEqual(
      ['2026-12-10T08:00', '2026-12-10T20:00', '2026-12-11T08:00', '2026-12-11T20:00'].map(at),
    );
    expect(doseTimesBetween(medicine({ doseTimes: [] }), NOW, at('2026-12-31T00:00'))).toEqual([]);
  });

  it('include the start of the time asked for and not its end', () => {
    const [from, to] = [at('2026-12-10T08:00'), at('2026-12-10T20:00')];
    expect(doseTimesBetween(medicine(), from, to)).toEqual([from]);
  });

  it('keep the strongest answer', () => {
    const dose = { medicationId: 'm', scheduledAt: '2026-12-10T02:30:00.000Z' };
    const statuses = statusByDose([
      { ...dose, status: 'taken' },
      { ...dose, scheduledAt: '2026-12-10T08:00:00+05:30', status: 'missed' },
    ]);
    expect([...statuses.values()]).toEqual(['taken']);
  });
});

describe('missed doses', () => {
  it('are those that nobody answered for 4 hours', () => {
    const statuses = new Map<string, DoseStatus>([
      [doseKey('m', at('2026-12-09T08:00')), 'skipped'],
    ]);
    const missed = (now: number) =>
      missedDoses('m', plan(), statuses, now).map(({ scheduledAt }) => Date.parse(scheduledAt));
    const before = ['2026-12-08T20:00', '2026-12-09T20:00'].map(at);
    expect(missed(NOW)).toEqual(before);
    expect(missed(NOW + 60_000)).toEqual([...before, at('2026-12-10T08:00')]);
  });

  it('are not counted for times before the phone began to remind', () => {
    const first = nextPlan('p', medicine(), undefined, none, NOW);
    expect(missedDoses('m', first, none, at('2026-12-10T23:00'))).toEqual([]);
    const changed = nextPlan('p', medicine({ doseTimes: ['10:00'] }), plan(), none, NOW);
    expect(missedDoses('m', changed, none, at('2026-12-10T23:00'))).toEqual([]);
  });
});

describe('reminders', () => {
  const remind = (changes: Partial<Medication>, limit = 400, statuses = none) => {
    const entry = medicine(changes);
    const next = nextPlan('p', entry, undefined, statuses, NOW);
    const planned = [{ name: 'Ravi', medicine: entry, plan: next, statuses, wasWarned: false }];
    return remindersFor(((key: string) => key) as never, planned, NOW, limit);
  };

  it('stop after the last day', () => {
    const times = remind({ endDate: '2026-12-11' }).map(({ at: time }) => time);
    expect(times).toEqual(['2026-12-10T20:00', '2026-12-11T08:00', '2026-12-11T20:00'].map(at));
  });

  it('leave out a dose that was taken early', () => {
    const taken = new Map<string, DoseStatus>([[doseKey('m', at('2026-12-10T20:00')), 'taken']]);
    expect(remind({ endDate: '2026-12-10' }, 400, taken)).toEqual([]);
  });

  it('end with a request to open the app when the phone allows no more', () => {
    const reminders = remind({}, 5);
    expect(reminders.map(({ target }) => target.kind)).toEqual([
      'dose',
      'dose',
      'dose',
      'dose',
      'renew',
    ]);
  });
});

describe('the supply', () => {
  const supply = (unitsRemaining: number, changes: Partial<Medication> = {}) =>
    medicine({ unitsPerDose: 1, unitsRemaining, ...changes });

  it('is counted in days', () => {
    expect(daysOfSupply(supply(6))).toBe(3);
    expect(daysOfSupply(supply(5, { unitsPerDose: 0.5 }))).toBe(5);
    expect(daysOfSupply(medicine())).toBeNull();
    expect(daysOfSupply(supply(6, { doseTimes: [] }))).toBeNull();
  });

  it('is low from 3 days on', () => {
    expect(lowSupplyAt(supply(6), none, NOW)).toBe(NOW);
    expect(lowSupplyAt(supply(0), none, NOW)).toBe(NOW);
    expect(lowSupplyAt(supply(6.5), none, NOW)).not.toBe(NOW);
  });

  it('becomes low with the dose that leaves 3 days', () => {
    // 8 left: after this evening 7, and after tomorrow morning 6, which is 3 days.
    const taken = new Map<string, DoseStatus>([[doseKey('m', at('2026-12-10T08:00')), 'taken']]);
    expect(lowSupplyAt(supply(8), taken, NOW)).toBe(at('2026-12-11T08:00'));
  });

  it('is never low when it is enough for the rest of the course', () => {
    expect(lowSupplyAt(supply(2, { endDate: '2026-12-10' }), none, NOW)).toBeNull();
    expect(lowSupplyAt(supply(0, { endDate: '2026-12-10' }), none, NOW)).toBe(NOW);
  });

  it('is warned about once, until there is more', () => {
    const first = nextPlan('p', supply(6), undefined, none, NOW);
    expect(first.refillAt).toBe(NOW);
    const later = nextPlan('p', supply(5), first, none, NOW + 1000);
    expect(later.refillAt).toBe(NOW);
    const refilled = nextPlan('p', supply(60), later, none, NOW + 2000);
    expect(refilled.refillAt).toBeGreaterThan(NOW + 2000);
  });
});

it('shows how many of the doses of the last 30 days were taken', () => {
  const statuses = new Map<string, DoseStatus>([
    [doseKey('m', at('2026-11-10T08:00')), 'taken'],
    [doseKey('m', at('2026-11-11T08:00')), 'taken'],
    [doseKey('m', at('2026-12-10T00:10')), 'missed'],
    [doseKey('m', at('2026-12-10T08:00')), 'taken'],
    [doseKey('other', at('2026-12-10T08:00')), 'skipped'],
  ]);
  const adherence = adherenceOf('m', statuses, NOW)!;
  expect(adherence).toMatchObject({ taken: 2, total: 3, percent: 67 });
  expect(adherence.days).toHaveLength(30);
  expect(adherence.days[0]).toEqual({ day: '2026-11-11', taken: 1, total: 1 });
  expect(adherence.days[29]).toEqual({ day: '2026-12-10', taken: 1, total: 2 });
  expect(adherenceOf('unknown', statuses, NOW)).toBeNull();
});
