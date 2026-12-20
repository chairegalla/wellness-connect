import { afterEach, describe, expect, it, vi } from 'vitest';
import { countFromEnv, listFromEnv } from './env.js';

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

describe('listFromEnv', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([undefined, '', ' ', ' , '])('uses the default for %j', (value) => {
    vi.stubEnv('SOME_LIST', value);
    expect(listFromEnv('SOME_LIST', ['a'])).toEqual(['a']);
  });

  it('reads the items between the commas', () => {
    vi.stubEnv('SOME_LIST', 'one, two words,,three');
    expect(listFromEnv('SOME_LIST', ['a'])).toEqual(['one', 'two words', 'three']);
  });
});
