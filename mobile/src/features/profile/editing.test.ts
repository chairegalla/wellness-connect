import type { Profile } from '@wellness/contracts';
import { addAllergy, editSchema, parseContactMobile, toEditValues, toUpdate } from './editing';

const PROFILE: Profile = {
  id: 'profile-1',
  hisPatientId: 'MRN-1',
  fullName: 'Asha Rao',
  dateOfBirth: '1988-07-09',
  gender: 'female',
  mobile: '+919876543210',
  email: 'asha@example.com',
  address: null,
  bloodGroup: 'B+',
  allergies: ['Penicillin'],
  emergencyContact: { name: 'Ravi', mobile: '+14155550123', relationship: 'Husband' },
};
const VALUES = toEditValues(PROFILE);

const problems = (changes: Partial<typeof VALUES>) =>
  (editSchema.safeParse({ ...VALUES, ...changes }).error?.issues ?? []).map(
    ({ path, message }) => `${path.join('.')}: ${message}`,
  );

it.each([
  ['98765 43210', '+919876543210'],
  ['09876543210', '+919876543210'],
  ['+91 98765-43210', '+919876543210'],
  ['+1 (415) 555-0123', '+14155550123'],
  ['0014155550123', '+14155550123'],
  ['12345', null],
  ['+12', null],
])('reads the contact number %s as %s', (input, expected) => {
  expect(parseContactMobile(input)).toBe(expected);
});

it('adds an allergy once, whatever its capital letters', () => {
  expect(addAllergy(['Penicillin'], ' peanuts ')).toEqual(['Penicillin', 'peanuts']);
  expect(addAllergy(['Penicillin'], 'PENICILLIN')).toEqual(['Penicillin']);
  expect(addAllergy(['Penicillin'], '  ')).toEqual(['Penicillin']);
});

describe('what is sent', () => {
  it('is nothing when nothing was changed', () => {
    expect(toUpdate(PROFILE, VALUES)).toEqual({});
  });

  it('is only what was changed, with null for what was cleared', () => {
    const values = {
      ...VALUES,
      email: '',
      address: ' 12 Lake Road ',
      bloodGroup: 'unknown' as const,
      contactName: '',
      contactMobile: '',
      contactRelationship: '',
    };
    expect(toUpdate(PROFILE, values)).toEqual({
      email: null,
      address: '12 Lake Road',
      bloodGroup: null,
      emergencyContact: null,
    });
  });

  it('includes an allergy that was typed but not added, and an emptied list', () => {
    expect(toUpdate(PROFILE, { ...VALUES, newAllergy: 'Latex' })).toEqual({
      allergies: ['Penicillin', 'Latex'],
    });
    expect(toUpdate(PROFILE, { ...VALUES, allergies: [] })).toEqual({ allergies: [] });
  });
});

describe('checks', () => {
  it('accepts the saved profile and an empty one', () => {
    expect(problems({})).toEqual([]);
    expect(
      problems({ email: '', contactName: '', contactMobile: '', contactRelationship: '' }),
    ).toEqual([]);
  });

  it('finds an invalid email address and contact number', () => {
    expect(problems({ email: 'asha@' })).toEqual(['email: editProfile.emailInvalid']);
    // Both at once, so that the patient does not find them one by one.
    expect(problems({ email: 'asha@', contactMobile: '123' })).toEqual([
      'email: editProfile.emailInvalid',
      'contactMobile: editProfile.contactMobileInvalid',
    ]);
    expect(problems({ contactMobile: '123' })).toEqual([
      'contactMobile: editProfile.contactMobileInvalid',
    ]);
  });

  it('needs the whole emergency contact or none of it', () => {
    expect(problems({ contactMobile: '', contactRelationship: ' ' })).toEqual([
      'contactMobile: editProfile.contactIncomplete',
      'contactRelationship: editProfile.contactIncomplete',
    ]);
  });

  it('allows no more than 50 allergies, counting the typed one', () => {
    const allergies = Array.from({ length: 50 }, (_, index) => `Allergy ${index}`);
    expect(problems({ allergies })).toEqual([]);
    expect(problems({ allergies, newAllergy: 'One more' })).toEqual([
      'newAllergy: editProfile.tooManyAllergies',
    ]);
  });
});
