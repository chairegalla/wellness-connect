import type { Branch, DoctorSearch } from '@wellness/contracts';
import type { TFunction } from 'i18next';

export const FEE_BANDS = ['under500', 'from500to1000', 'over1000'] as const;
export type FeeBand = (typeof FEE_BANDS)[number];

/** What the patient chose in the filter sheet. A missing entry means "any". */
export type Filters = Pick<
  DoctorSearch,
  'branchId' | 'specialty' | 'mode' | 'language' | 'gender'
> & { fee?: FeeBand };

/** Both ends are included, in paise. */
const FEE_LIMITS: Record<FeeBand, Pick<DoctorSearch, 'minFeePaise' | 'maxFeePaise'>> = {
  under500: { maxFeePaise: 49_999 },
  from500to1000: { minFeePaise: 50_000, maxFeePaise: 100_000 },
  over1000: { minFeePaise: 100_001 },
};

export function toSearch(text: string, { fee, ...filters }: Filters): DoctorSearch {
  return { text: text.trim() || undefined, ...filters, ...(fee && FEE_LIMITS[fee]) };
}

/** The chosen filters in words, such as "Ameerpet" and "Video". */
export function describeFilters(t: TFunction, filters: Filters, branches: Branch[]): string[] {
  const { branchId, specialty, mode, language, gender, fee } = filters;
  const branch = branches.find((item) => item.branchId === branchId);
  return [
    branchId && (branch ? shortBranchName(branch.name) : t('doctors.branch')),
    specialty,
    mode && t(`doctors.modes.${mode}`),
    language,
    gender && t(`details.${gender}`),
    fee && t(`doctors.fees.${fee}`),
  ].filter((text) => text !== undefined);
}

/** "Wellness Hospitals - Kompally" is "Kompally" inside the hospital's own app. */
export function shortBranchName(name: string): string {
  return name.replace(/^Wellness Hospitals\s*-\s*/i, '');
}
