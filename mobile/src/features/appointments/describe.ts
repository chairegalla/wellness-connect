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

/** The status in words, or null when the hospital never closed a visit that is over. */
export function describeState(
  t: TFunction,
  { status, queueNumber, hospitalChange }: Appointment,
  isOver: boolean,
): string | null {
  if (hospitalChange?.kind === 'moved') return t('appointments.needsAnswer');
  if (hospitalChange?.kind === 'cancelled') return t('appointments.cancelledByHospital');
  if (queueNumber !== null) return t('appointments.inQueue', { number: queueNumber });
  return status === 'confirmed' && isOver ? null : t(`appointments.statuses.${status}`);
}

export function doctorName(t: TFunction, { doctor }: Appointment): string {
  return doctor?.name ?? t('appointments.unknownDoctor');
}
