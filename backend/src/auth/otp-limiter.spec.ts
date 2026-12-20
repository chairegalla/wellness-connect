import { describe, expect, it } from 'vitest';
import { networkOf } from './otp-limiter.js';

describe('the address that codes are counted for', () => {
  it.each([
    ['49.36.10.20', '49.36.10.20'],
    ['::ffff:49.36.10.20', '49.36.10.20'],
    // All addresses of one home or phone.
    ['2409:4070:0:12::1', '2409:4070:0:12'],
    ['2409:4070:0000:0012:aaaa:bbbb:cccc:dddd', '2409:4070:0:12'],
    ['2409:4070::5', '2409:4070:0:0'],
  ])('%s is %s', (address, network) => {
    expect(networkOf(address)).toBe(network);
  });

  it.each(['10.0.3.4', '172.20.0.1', '192.168.1.5', '127.0.0.1', '::1', '::ffff:10.0.3.4', 'x'])(
    'is not there for %s, because it is our own network or no address',
    (address) => {
      expect(networkOf(address)).toBeUndefined();
    },
  );
});
