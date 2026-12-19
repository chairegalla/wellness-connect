import { describe, expect, it } from 'vitest';
import { isSameName } from './names.js';

describe('isSameName', () => {
  it.each([
    ['Aarav Rao', 'aarav  RAO'],
    ['Lakshmi Rao', 'Lakshmi Prasanna Rao'],
    ['L. Rao', 'Lakshmi Prasanna Rao'],
    ['Rao Lakshmi', 'Lakshmi Rao'],
    ['లక్ష్మి రావు', 'లక్ష్మి రావు'],
  ])('accepts %s for %s', (first, second) => {
    expect(isSameName(first, second)).toBe(true);
    expect(isSameName(second, first)).toBe(true);
  });

  it.each([
    ['Aarav Rao', 'Arjun Rao'],
    ['Diya Rao', 'Diya Reddy'],
    ['Rao Rao', 'Lakshmi Rao'],
  ])('tells %s from %s', (first, second) => {
    expect(isSameName(first, second)).toBe(false);
    expect(isSameName(second, first)).toBe(false);
  });
});
