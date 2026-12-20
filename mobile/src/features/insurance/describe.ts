import type { ClaimSummary, InsurancePolicy } from '@wellness/contracts';
import type { TFunction } from 'i18next';
import { formatDate } from '@/lib/dates';
import { formatRupees } from '@/lib/money';

export const policyDates = ({ validFrom, validTo }: InsurancePolicy) =>
  `${formatDate(validFrom)} – ${formatDate(validTo)}`;

export const claimTitle = (t: TFunction, { kind, claimId }: ClaimSummary) =>
  t(`claim.kinds.${kind}`, { id: claimId });

const TONES = {
  submitted: 'muted',
  'query-raised': 'danger',
  approved: 'ok',
  'partially-approved': 'ok',
  rejected: 'danger',
  settled: 'ok',
} as const;

/** How a claim stands, with the amount once the insurer has approved one. */
export function claimState(t: TFunction, { status, approvedPaise }: ClaimSummary) {
  const name = t(`claim.statuses.${status}`);
  const hasAmount = approvedPaise !== null && status !== 'rejected';
  return {
    text: hasAmount ? `${name} · ${formatRupees(approvedPaise)}` : name,
    tone: TONES[status],
  };
}
