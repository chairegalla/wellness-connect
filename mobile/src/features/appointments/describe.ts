import type { Appointment, ConsultationMode } from '@wellness/contracts';
import type { TFunction } from 'i18next';
import { shortBranchName } from '@/features/doctors/filters';

/** The server has the same limit, and the last word. */
const CHANGE_CUTOFF_MS = 2 * 60 * 60_000;

export function isInTimeToChange({ startsAt }: Appointment): boolean {
  return Date.parse(startsAt) - Date.now() >= CHANGE_CUTOFF_MS;
}

/** For example "In-person · Ameerpet". */
export function describePlace(
  t: TFunction,
  mode: ConsultationMode,
  branch: { name: string } | null | undefined,
): string {
  const type = t(`doctors.modes.${mode}`);
  return branch ? `${type} · ${shortBranchName(branch.name)}` : type;
}

export function doctorName(t: TFunction, { doctor }: Appointment): string {
  return doctor?.name ?? t('appointments.unknownDoctor');
}
