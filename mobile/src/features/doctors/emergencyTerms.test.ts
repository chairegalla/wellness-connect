import { mayBeEmergency } from './emergencyTerms';

describe('mayBeEmergency', () => {
  it.each([
    'chest pain',
    'Chest pains since morning',
    'pain in my chest',
    'stroke',
    "can't breathe",
    'can’t breathe',
    'vomiting blood',
    'seizures',
    'snake bite',
  ])('recognises "%s"', (text) => {
    expect(mayBeEmergency(text)).toBe(true);
  });

  it.each(['', 'che', 'back pain', 'cardiology', 'Dr. Arjun Reddy', 'blood sugar', 'keep fit'])(
    'leaves "%s" alone',
    (text) => {
      expect(mayBeEmergency(text)).toBe(false);
    },
  );
});
