import { describe, expect, it } from 'vitest';
import { isPrescribed, packsFor } from './prescribed-medicine.js';

const METFORMIN = {
  name: 'Metformin 500 mg Tablet',
  genericName: 'Metformin',
  strength: '500 mg',
  form: 'tablet',
};
const prescribed = (medicineName: string, ...ingredients: string[]) => ({
  medicineName,
  ingredients,
});

describe('isPrescribed', () => {
  it('finds the medicine, whatever the case and the place of its form', () => {
    expect(isPrescribed(prescribed('METFORMIN 500 mg', 'metformin'), METFORMIN)).toBe(true);
    expect(isPrescribed(prescribed('Metformin 500mg tablets', 'Metformin'), METFORMIN)).toBe(true);
    const suspension = {
      name: 'Amoxicillin Oral Suspension',
      genericName: 'Amoxicillin',
      strength: '250 mg/5 ml',
      form: 'suspension',
    };
    const item = prescribed('Amoxicillin oral suspension 250 mg/5 ml', 'Amoxicillin');
    expect(isPrescribed(item, suspension)).toBe(true);
  });

  it.each([
    ['another strength', 'Metformin 850 mg Tablet', 'Metformin', '850 mg'],
    ['a decimal of the same digits', 'Metformin 2.500 mg Tablet', 'Metformin', '2.500 mg'],
    ['a slow-release form', 'Metformin 500 mg SR Tablet', 'Metformin', '500 mg'],
    [
      'a combination',
      'Metformin 500 mg Glimepiride 1 mg Tablet',
      'Metformin Glimepiride',
      '500 mg/1 mg',
    ],
    ['another ingredient', 'Metformin 500 mg Tablet', 'Sitagliptin', '500 mg'],
  ])('does not take %s for it', (_what, name, genericName, strength) => {
    const item = prescribed('Metformin 500 mg', 'Metformin');
    expect(isPrescribed(item, { name, genericName, strength, form: 'tablet' })).toBe(false);
  });

  it('finds nothing when the ingredients are not known', () => {
    expect(isPrescribed(prescribed('Metformin 500 mg'), METFORMIN)).toBe(false);
  });
});

describe('packsFor', () => {
  const twiceADay = { timing: ['morning' as const, 'night' as const], durationDays: 90 };

  it.each([
    ['1 tablet', '20 tablets', 9],
    ['1 tablet', '15 tablets', 12],
    ['0.5 tablet', '20 tablets', 5],
    ['5 ml', '60 ml bottle', 15],
    ['1 tablet', '1000 tablets', 1],
  ])('fills up the last pack: %s from %s', (dose, packSize, packs) => {
    expect(packsFor({ dose, ...twiceADay }, packSize)).toBe(packs);
  });

  it.each([
    ['when needed', { dose: '1 tablet', timing: [], durationDays: 5 }, '15 tablets'],
    ['without an end', { dose: '1 tablet', timing: twiceADay.timing }, '15 tablets'],
    ['in other units', { dose: '10 units', ...twiceADay }, '3 ml pen'],
    ['in words', { dose: 'one tablet', ...twiceADay }, '15 tablets'],
  ])('does not guess for a dose %s', (_what, item, packSize) => {
    expect(packsFor(item, packSize)).toBeNull();
  });
});
