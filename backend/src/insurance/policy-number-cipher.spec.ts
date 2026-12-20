import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { policyNumberEnding, PolicyNumberCipher } from './policy-number-cipher.js';

const NUMBER = 'SGI-HLT-0045821';
const ID = 'policy-1';

describe('PolicyNumberCipher', () => {
  beforeEach(() => {
    vi.stubEnv('POLICY_NUMBER_KEY', Buffer.alloc(32, 1).toString('base64'));
  });
  afterEach(() => vi.unstubAllEnvs());

  it('gives the number back, and never encrypts it the same way twice', () => {
    const cipher = new PolicyNumberCipher();
    const [first, second] = [cipher.encrypt(NUMBER, ID), cipher.encrypt(NUMBER, ID)];

    expect(first).not.toBe(second);
    expect(cipher.decrypt(first, ID)).toBe(NUMBER);
    expect(cipher.decrypt(second, ID)).toBe(NUMBER);
  });

  it('refuses a value that was changed, belongs to another policy or has another key', () => {
    const cipher = new PolicyNumberCipher();
    const encrypted = cipher.encrypt(NUMBER, ID);
    const bytes = Buffer.from(encrypted.slice(3), 'base64url');
    bytes.writeUInt8(bytes.readUInt8(bytes.length - 1) ^ 1, bytes.length - 1);

    expect(() => cipher.decrypt(`v1.${bytes.toString('base64url')}`, ID)).toThrow();
    expect(() => cipher.decrypt('v1.', ID)).toThrow();
    expect(() => cipher.decrypt(encrypted, 'policy-2')).toThrow();
    expect(() => cipher.decrypt(`v2${encrypted.slice(2)}`, ID)).toThrow('Unknown');
    vi.stubEnv('POLICY_NUMBER_KEY', Buffer.alloc(32, 2).toString('base64'));
    expect(() => new PolicyNumberCipher().decrypt(encrypted, ID)).toThrow();
  });

  it.each(['', 'short', Buffer.alloc(16).toString('base64')])('needs more than "%s"', (key) => {
    vi.stubEnv('POLICY_NUMBER_KEY', key);
    expect(() => new PolicyNumberCipher()).toThrow('POLICY_NUMBER_KEY');
  });
});

describe('policyNumberEnding', () => {
  it.each([
    [NUMBER, '5821'],
    ['12345', '45'],
    ['1', ''],
  ])('shows at most half of %s', (number, ending) => {
    expect(policyNumberEnding(number)).toBe(ending);
  });
});
