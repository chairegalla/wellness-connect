import { toPaise } from './amount';

it.each([
  ['1,500', 150_000],
  ['₹ 99.50', 9_950],
  ['0.29', 29],
  ['1.005', null],
  ['', null],
  ['-5', null],
  ['12a', null],
])('reads "%s" as %s paise', (text, paise) => expect(toPaise(text)).toBe(paise));
