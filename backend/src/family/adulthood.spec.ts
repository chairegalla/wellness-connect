import { describe, expect, it } from 'vitest';
import { eighteenthBirthday } from '../config/age.js';
import { consentDeadline } from './adulthood.js';

describe('turning 18', () => {
  it.each([
    ['2008-12-18', '2026-12-17T18:30:00.000Z'],
    // There is no 29 February 2026.
    ['2008-02-29', '2026-02-28T18:30:00.000Z'],
  ])('starts at midnight in India for someone born on %s', (born, expected) => {
    expect(eighteenthBirthday(new Date(born)).toISOString()).toBe(expected);
  });

  it('leaves 90 days from the birthday to agree', () => {
    const now = new Date('2026-12-18T06:00:00Z');
    expect(consentDeadline(new Date('2008-12-18'), now).toISOString()).toBe(
      '2027-03-17T18:30:00.000Z',
    );
  });

  it('leaves at least 30 days when the number became known late', () => {
    const now = new Date('2026-12-18T06:00:00Z');
    expect(consentDeadline(new Date('2008-01-01'), now).toISOString()).toBe(
      '2027-01-17T06:00:00.000Z',
    );
  });
});
