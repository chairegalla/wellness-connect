import { afterEach, describe, expect, it, vi } from 'vitest';
import { countFromEnv } from './env.js';

describe('countFromEnv', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([undefined, '', ' '])('uses the default for %j', (value) => {
    vi.stubEnv('SOME_LIMIT', value);
    expect(countFromEnv('SOME_LIMIT', 5)).toBe(5);
  });

  it('reads a whole number', () => {
    vi.stubEnv('SOME_LIMIT', '12');
    expect(countFromEnv('SOME_LIMIT', 5)).toBe(12);
  });

  it.each(['0', '-1', '2.5', 'five', '5 per day'])('refuses %j', (value) => {
    vi.stubEnv('SOME_LIMIT', value);
    expect(() => countFromEnv('SOME_LIMIT', 5)).toThrow('SOME_LIMIT');
  });
});
