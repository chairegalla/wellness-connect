import { describe, expect, it } from 'vitest';
import { matchingAllergies, nameWords } from './allergy-match.js';

const match = (name: string, ingredients: string[], allergies: string[]) =>
  matchingAllergies({ name, ingredients }, allergies);

describe('matchingAllergies', () => {
  it.each([
    ['upper and lower case', 'Crocin 650', ['PARACETAMOL'], 'paracetamol'],
    ['upper and lower case', 'Crocin 650', ['Paracetamol'], 'ParaCetamol'],
    ['the name when no ingredient is known', 'ASPIRIN 75 mg Tablet', [], 'aspirin'],
    ['one part of a combination', 'Augmentin', ['Amoxicillin + Clavulanic acid'], 'amoxicillin'],
    ['the second part', 'Augmentin', ['Amoxicillin + Clavulanic Acid'], 'clavulanic acid'],
    ['a longer ingredient', 'Penidure', ['Benzathine Penicillin G'], 'Penicillin'],
    ['a plural', 'Penidure', ['Benzathine Penicillin G'], 'Penicillins'],
    ['free text', 'Ecosprin', ['Aspirin'], 'Rash after taking aspirin (2019)'],
    ['a strength in the allergy', 'Crocin', ['Paracetamol'], 'Paracetamol 500mg tablets'],
    ['Telugu', 'పారాసిటమాల్ 500 mg', [], 'పారాసిటమాల్'],
  ])('finds %s: %s', (_case, name, ingredients, allergy) => {
    expect(match(name, ingredients, ['Dust', allergy])).toEqual([allergy]);
  });

  it.each([
    ['another medicine', 'Metformin 500 mg', ['Metformin'], 'Penicillin'],
    ['part of a word', 'Sulfasalazine', ['Sulfasalazine'], 'Sulfa'],
    [
      'only the form and strength',
      'Metformin 500 mg Tablet',
      ['Metformin'],
      'Aspirin 500 mg tablet',
    ],
    ['an allergy with no words in it', 'Metformin', ['Metformin'], '500 mg'],
    ['words that are not next to each other', 'Folic acid', ['Folic acid'], 'Folic xyz acid'],
  ])('does not find %s', (_case, name, ingredients, allergy) => {
    expect(match(name, ingredients, [allergy])).toEqual([]);
  });

  it('finds every allergy that matches, and none without any', () => {
    expect(
      match('X', ['Amoxicillin', 'Paracetamol'], ['amoxicillin', 'Dust', 'paracetamol']),
    ).toEqual(['amoxicillin', 'paracetamol']);
    expect(match('Crocin', ['Paracetamol'], [])).toEqual([]);
  });
});

it('nameWords leaves out strengths and forms', () => {
  expect(nameWords('Tab. Amoxicillin 250 mg/5 ml Oral Suspension')).toEqual(['amoxicillin']);
});
