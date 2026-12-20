import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LabReportChange } from '../integrations/ports/records.port.js';
import { ReportReleasePolicy } from './report-release.js';

const REPORTED = '2026-12-18T10:00:00+05:30';
const CHANGED = '2026-12-19T10:00:00+05:30';

function report(changes: Partial<LabReportChange> = {}): LabReportChange {
  return {
    reportId: 'RPT-1',
    patientId: 'MRN-1',
    branchId: 'BR-AMP',
    title: 'Test',
    category: 'histopathology',
    orderedByDoctorId: 'DR-001',
    collectedAt: '2026-12-17T10:00:00+05:30',
    reportedAt: REPORTED,
    changedAt: CHANGED,
    status: 'final',
    releasedToPatient: false,
    ...changes,
  };
}

describe('ReportReleasePolicy', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['final', false, 'awaiting-review'],
    ['partial', false, 'awaiting-review'],
    ['pending', false, 'pending'],
    ['final', null, 'collect-from-doctor'],
    ['partial', null, 'collect-from-doctor'],
    ['pending', null, 'pending'],
    ['final', true, 'final'],
    ['partial', true, 'partial'],
  ] as const)('a sensitive %s report with release %s is %s', (status, released, expected) => {
    const changes = { status, releasedToPatient: released };
    const policy = new ReportReleasePolicy();

    expect(policy.statusOf(report(changes))).toBe(expected);
    expect(policy.mayShowResults(report(changes))).toBe(released === true);
    expect(policy.statusOf(report({ ...changes, category: 'biochemistry' }))).toBe(status);
  });

  it('holds a report back when the release flag is missing altogether', () => {
    const broken = report({ releasedToPatient: undefined as never });
    expect(new ReportReleasePolicy().statusOf(broken)).toBe('awaiting-review');
  });

  it.each(['HIV', 'Histopathology', 'Tumour Markers', ' tumor_markers ', '', '  ', undefined])(
    'counts the category %j as sensitive',
    (category) => {
      const item = report({ category: category as string });
      expect(new ReportReleasePolicy().isSensitive(item)).toBe(true);
    },
  );

  it('takes the list from the settings instead of the default one', () => {
    vi.stubEnv('SENSITIVE_REPORT_CATEGORIES', 'Serology – HIV, genetics');
    const policy = new ReportReleasePolicy();
    const isSensitive = (category: string) => policy.isSensitive(report({ category }));

    expect(isSensitive('serology hiv')).toBe(true);
    expect(isSensitive('Genetics')).toBe(true);
    expect(isSensitive('serology')).toBe(false);
    expect(isSensitive('histopathology')).toBe(false);
  });

  it('knows since when a report is ready', () => {
    const policy = new ReportReleasePolicy();
    const since = (changes: Partial<LabReportChange>) =>
      policy.readySince(report(changes))?.toISOString();
    const iso = (time: string) => new Date(time).toISOString();
    const ordinary = { category: 'biochemistry' };
    const releasedAt = '2026-12-18T18:00:00+05:30';

    // A correction a day later does not make it new.
    expect(since(ordinary)).toBe(iso(REPORTED));
    expect(since({ releasedToPatient: true, releasedAt })).toBe(iso(releasedAt));
    expect(since({ releasedToPatient: true })).toBe(iso(CHANGED));
    // Released while some results were still missing.
    const early = '2026-12-17T18:00:00+05:30';
    expect(since({ releasedToPatient: true, releasedAt: early })).toBe(iso(REPORTED));
    expect(since({ releasedToPatient: false })).toBeUndefined();
    expect(since({ releasedToPatient: null })).toBeUndefined();
    expect(since({ ...ordinary, status: 'partial' })).toBeUndefined();
  });
});
