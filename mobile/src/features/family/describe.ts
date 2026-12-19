import type { FamilyMember } from '@wellness/contracts';
import type { TFunction } from 'i18next';
import { ageOf } from '@/lib/dates';

/** For example "Child · 9 years old". */
export function describeMember(
  t: TFunction,
  { relationship, dateOfBirth }: Pick<FamilyMember, 'relationship' | 'dateOfBirth'>,
): string {
  const age = ageOf(dateOfBirth);
  const ageText = age === 0 ? t('family.ageUnderOne') : t('family.age', { count: age });
  return `${t(`family.relationships.${relationship}`)} · ${ageText}`;
}
