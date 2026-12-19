import type { Claim, Insurer, PolicyVerification } from '../../ports/insurance.port.js';
import { istDate, istDateTime } from './clock.js';
import { BRANCH } from './organisation.js';
import { PATIENT } from './patients.js';

const { ameerpet: AMP, begumpet: BEG, nizamabad: NZB } = BRANCH;
const EVERY_BRANCH = Object.values(BRANCH);

// Made-up insurers. Empanelment differs by branch, so cashless is not available everywhere.
export const INSURERS: Insurer[] = [
  {
    insurerId: 'INS-01',
    name: 'Suraksha General Insurance',
    kind: 'insurer',
    cashlessBranchIds: EVERY_BRANCH,
  },
  {
    insurerId: 'INS-02',
    name: 'Niramaya Health Insurance',
    kind: 'insurer',
    cashlessBranchIds: [AMP, BEG],
  },
  {
    insurerId: 'INS-03',
    name: 'Sahayog TPA Services',
    kind: 'tpa',
    cashlessBranchIds: EVERY_BRANCH,
  },
  {
    insurerId: 'INS-04',
    name: 'Arogya Shield Insurance',
    kind: 'insurer',
    cashlessBranchIds: [NZB],
  },
  {
    insurerId: 'INS-05',
    name: 'State Employees Health Scheme',
    kind: 'government-scheme',
    cashlessBranchIds: [AMP],
  },
];

export const POLICY = {
  /** The Rao family floater policy; verifies with coverage. */
  raoFamily: { insurerId: 'INS-01', policyNumber: 'SGI-HLT-0045821' },
  /** A lapsed policy; verification is rejected. */
  lapsed: { insurerId: 'INS-02', policyNumber: 'NHI-778812' },
  /** A government scheme card; verifies with coverage. */
  stateScheme: { insurerId: 'INS-05', policyNumber: 'SEHS-TS-334455' },
} as const;

/** Verification results by `${insurerId}:${policyNumber}`. Any other policy stays pending. */
export function buildPolicyVerifications(now: Date): Map<string, PolicyVerification> {
  const key = (policy: { insurerId: string; policyNumber: string }) =>
    `${policy.insurerId}:${policy.policyNumber}`;
  return new Map<string, PolicyVerification>([
    [
      key(POLICY.raoFamily),
      {
        status: 'verified',
        coverage: {
          sumInsuredPaise: 50_000_000,
          availablePaise: 41_250_000,
          validFrom: istDate(now, -200),
          validTo: istDate(now, 165),
          coPayPercent: 10,
        },
      },
    ],
    [
      key(POLICY.lapsed),
      { status: 'rejected', reason: 'The policy lapsed because the renewal premium was not paid.' },
    ],
    [
      key(POLICY.stateScheme),
      {
        status: 'verified',
        coverage: {
          sumInsuredPaise: 50_000_000,
          availablePaise: 50_000_000,
          validFrom: istDate(now, -90),
          validTo: istDate(now, 275),
        },
      },
    ],
  ]);
}

export function buildClaims(now: Date): Claim[] {
  return [
    {
      claimId: 'CLM-4001',
      patientId: PATIENT.kamala,
      insurerId: POLICY.raoFamily.insurerId,
      policyNumber: POLICY.raoFamily.policyNumber,
      type: 'cashless',
      stage: 'pre-auth-approved',
      claimedPaise: 2_500_000,
      approvedPaise: 1_500_000,
      updatedAt: istDateTime(now, -2, '15:30'),
    },
    {
      claimId: 'CLM-4002',
      patientId: PATIENT.lakshmi,
      insurerId: POLICY.raoFamily.insurerId,
      policyNumber: POLICY.raoFamily.policyNumber,
      type: 'reimbursement',
      stage: 'query-raised',
      claimedPaise: 1_250_000,
      queryMessage: 'Please upload the discharge summary and the itemised pharmacy bills.',
      updatedAt: istDateTime(now, -6, '11:00'),
    },
  ];
}
