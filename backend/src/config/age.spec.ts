import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ageInYears } from './age.js';

describe('ageInYears', () => {
  // Already the 21st in India.
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-20T20:00:00Z') }));
  afterEach(() => void vi.useRealTimers());

  it.each([
    ['2000-12-21', 26],
    ['2000-12-22', 25],
    ['2000-01-01', 26],
    ['2026-12-21', 0],
  ])('counts whole years for someone born on %s', (dateOfBirth, age) => {
    expect(ageInYears(dateOfBirth)).toBe(age);
  });
});
