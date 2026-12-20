import { describe, expect, it } from 'vitest';
import type { DoseStatus } from '../generated/prisma/enums.js';
import { mergeDoses, winner, type Dose } from './dose-merge.js';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 18, 2, minute));
const dose = (status: DoseStatus, recorded = 0, scheduled = 0): Dose => ({
  medicationId: 'm',
  scheduledAt: at(scheduled),
  status,
  recordedAt: at(recorded),
});

describe('winner', () => {
  it.each([
    ['TAKEN', 'SKIPPED'],
    ['TAKEN', 'MISSED'],
    ['SKIPPED', 'MISSED'],
  ] as const)('%s counts over %s, whichever came first', (strong, weak) => {
    for (const [first, second] of [
      [1, 2],
      [2, 1],
    ]) {
      const [a, b] = [dose(strong, first), dose(weak, second)];
      expect(winner(a, b)).toBe(a);
      expect(winner(b, a)).toBe(a);
    }
  });

  it('keeps the earlier of two that say the same', () => {
    const [early, late] = [dose('TAKEN', 1), dose('TAKEN', 2)];
    expect(winner(early, late)).toBe(early);
    expect(winner(late, early)).toBe(early);
  });
});

describe('mergeDoses', () => {
  it('saves a new dose once, also when it was sent twice', () => {
    const merged = mergeDoses([], [dose('SKIPPED', 1), dose('TAKEN', 2), dose('MISSED', 3)]);
    expect(merged).toEqual({
      current: [dose('TAKEN', 2)],
      toCreate: [dose('TAKEN', 2)],
      toUpdate: [],
      newlyTaken: [dose('TAKEN', 2)],
    });
  });

  it('changes nothing when the same batch arrives again', () => {
    const doses = [dose('TAKEN', 1), dose('SKIPPED', 1, 30)];
    expect(mergeDoses(doses, structuredClone(doses))).toEqual({
      current: doses,
      toCreate: [],
      toUpdate: [],
      newlyTaken: [],
    });
  });

  it('corrects a missed dose that another phone logged as taken', () => {
    const { toCreate, toUpdate, newlyTaken } = mergeDoses([dose('MISSED', 5)], [dose('TAKEN', 1)]);
    expect({ toCreate, toUpdate, newlyTaken }).toEqual({
      toCreate: [],
      toUpdate: [dose('TAKEN', 1)],
      newlyTaken: [dose('TAKEN', 1)],
    });
  });

  it('counts a dose that two people took for the same reminder once', () => {
    const { newlyTaken, toUpdate } = mergeDoses([dose('TAKEN', 5)], [dose('TAKEN', 1)]);
    expect(newlyTaken).toEqual([]);
    expect(toUpdate).toEqual([dose('TAKEN', 1)]);
  });
});
