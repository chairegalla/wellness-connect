import { hashPin, isEasyPin } from './pin';

jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));

it('refuses the PINs people guess first', () => {
  expect(['0000', '1111', '1234', '6789', '4321'].filter((pin) => !isEasyPin(pin))).toEqual([]);
  expect(['1357', '2580', '1122', '1998'].filter(isEasyPin)).toEqual([]);
});

it('gives different hashes for the same PIN on different phones', async () => {
  expect(await hashPin('2580', 'a')).not.toBe(await hashPin('2580', 'b'));
});
