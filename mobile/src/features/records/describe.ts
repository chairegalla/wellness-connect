import type { ReportSummary, VisitSummary } from '@wellness/contracts';
import type { TFunction } from 'i18next';
import { shortBranchName } from '@/features/doctors/filters';
import { formatDayOf } from '@/lib/dates';

type Origin = Pick<ReportSummary, 'doctor' | 'branch'>;

/** For example "Ameerpet · 8 Dec 2026". */
export function placeAndDay({ branch }: Origin, isoDateTime: string): string {
  return [branch && shortBranchName(branch.name), formatDayOf(isoDateTime)]
    .filter(Boolean)
    .join(' · ');
}

export function reportTone(status: ReportSummary['status']): 'ok' | 'muted' {
  return status === 'final' ? 'ok' : 'muted';
}

/** "Cardiology visit", "Video consultation" or "Hospital stay". */
export function visitName(t: TFunction, { type, doctor }: VisitSummary): string {
  return type === 'outpatient' && doctor
    ? t('records.visitTo', { specialty: doctor.specialty })
    : t(`records.visitTypes.${type}`);
}
