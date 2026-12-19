import {
  cleanMobile,
  detailsSchema,
  formatDateInput,
  isAdult,
  maskMobile,
  parseDate,
  toFullMobile,
} from './validation';

describe('mobile numbers', () => {
  it.each([
    ['9876543210', '9876543210'],
    ['98765 43210', '9876543210'],
    ['+91 98765-43210', '9876543210'],
    ['09876543210', '9876543210'],
    ['00919876543210', '9876543210'],
    // A number may itself start with 91.
    ['9198765432', '9198765432'],
  ])('reads %s', (input, expected) => {
    expect(cleanMobile(input)).toBe(expected);
  });

  it('accepts Indian mobile numbers only', () => {
    expect(toFullMobile('9876543210')).toBe('+919876543210');
    expect(toFullMobile('987654321')).toBeNull();
    expect(toFullMobile('1234567890')).toBeNull();
  });

  it('hides the middle of a number', () => {
    expect(maskMobile('+919876543210')).toBe('+91 98xxx x3210');
  });
});

describe('dates', () => {
  it('adds slashes while typing and lets them be deleted', () => {
    expect(['0', '09', '0907', '09071988', '09/07/19889'].map(formatDateInput)).toEqual([
      '0',
      '09',
      '09/07',
      '09/07/1988',
      '09/07/1988',
    ]);
  });

  it('accepts real dates only', () => {
    expect(parseDate('29/02/2000')).toBe('2000-02-29');
    expect(parseDate('29/02/2001')).toBeNull();
    expect(parseDate('13/13/1990')).toBeNull();
    expect(parseDate('09/07/88')).toBeNull();
  });

  it('counts age by the date in India', () => {
    // 19:00 UTC on 17 December is already 18 December in India.
    expect(isAdult('2008-12-18', new Date('2026-12-17T19:00:00Z'))).toBe(true);
    expect(isAdult('2008-12-18', new Date('2026-12-17T18:00:00Z'))).toBe(false);
  });
});

describe('details form', () => {
  const valid = { fullName: 'Asha Rao', dateOfBirth: '09/07/1988', gender: 'female' };
  const errors = (change: object) =>
    detailsSchema.safeParse({ ...valid, ...change }).error?.issues.map(({ message }) => message);

  it('explains what to correct', () => {
    expect(errors({})).toBeUndefined();
    expect(errors({ fullName: '  ' })).toEqual(['details.nameRequired']);
    expect(errors({ dateOfBirth: '31/02/1990' })).toEqual(['details.dateInvalid']);
    expect(errors({ dateOfBirth: '01/01/1800' })).toEqual(['details.dateInvalid']);
    expect(errors({ dateOfBirth: `01/01/${new Date().getFullYear() - 10}` })).toEqual([
      'details.under18',
    ]);
    expect(errors({ gender: undefined })).toEqual(['details.genderRequired']);
  });
});
