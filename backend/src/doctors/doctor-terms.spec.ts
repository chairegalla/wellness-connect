import { describe, expect, it } from 'vitest';
import { DOCTORS } from '../integrations/mock/fixtures/organisation.js';
import { relatedSpecialties, specialtiesForTerms, wordsOf } from './doctor-terms.js';

const ALL = [...new Set(DOCTORS.map((doctor) => doctor.specialty))];
const find = (text: string) => specialtiesForTerms(wordsOf(text));

describe('symptom keywords', () => {
  it.each([
    ['fever', ['General Medicine']],
    ['Chest pain', ['Cardiology', 'Pulmonology', 'General Medicine']],
    ['I have had back pain since Monday', ['Orthopaedics', 'Neurology']],
    ['headaches', ['General Medicine', 'Neurology']],
    ["my child's rash", ['Paediatrics', 'Dermatology']],
    ['knee clicking', ['Orthopaedics']],
    ['cardiologist', ['Cardiology']],
    ['breathles', ['Pulmonology', 'Cardiology']],
  ])('finds the specialties for "%s"', (text, specialties) => {
    expect(find(text)).toEqual(specialties);
  });

  it.each(['', '!!!', 'he', 'spaceship', 'జ్వరం'])('finds nothing for "%s"', (text) => {
    expect(find(text)).toEqual([]);
  });

  it('keeps the vowel signs of Indian scripts inside a word', () => {
    expect(wordsOf('జ్వరం, बुखार!')).toEqual(['జ్వరం', 'बुखार']);
  });
});

describe('related specialties', () => {
  it('recognises a misspelt specialty or symptom', () => {
    expect(relatedSpecialties(['cardiolgy'], undefined, ALL)[0]).toBe('Cardiology');
    expect(relatedSpecialties(['migrane'], undefined, ALL)[0]).toBe('Neurology');
  });

  it('starts with general medicine when the text says nothing', () => {
    expect(relatedSpecialties(['zzz'], undefined, ALL)[0]).toBe('General Medicine');
  });

  it('only names specialties the hospital has', () => {
    expect(relatedSpecialties(['cardiology'], 'Cardiology', ['Neurology', 'ENT'])).toEqual([]);
    for (const specialty of ALL) {
      expect(relatedSpecialties([], specialty, ALL).length).toBeGreaterThan(2);
    }
  });
});
