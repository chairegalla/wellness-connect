import { describe, expect, it } from 'vitest';
import { readConfig } from './app-config.service.js';

describe('readConfig', () => {
  it('opens everything to every version when nothing is set', () => {
    expect(readConfig({ PILOT_BRANCH_IDS: '', FEATURES_OFF: ' ' })).toEqual({
      minimumVersion: '0.0.0',
      recommendedVersion: '0.0.0',
      maintenance: null,
      features: {
        telehealth: true,
        payments: true,
        records: true,
        pharmacy: true,
        medications: true,
        insurance: true,
      },
      pilotBranchIds: null,
      emergencyPhone: '+919559551955',
      grievanceOfficer: null,
    });
  });

  it('reads every setting', () => {
    const config = readConfig({
      APP_MINIMUM_VERSION: '1.2.0',
      APP_RECOMMENDED_VERSION: '1.4.1',
      MAINTENANCE_STARTS_AT: '2027-01-10T01:00:00+05:30',
      MAINTENANCE_ENDS_AT: '2027-01-10T03:00:00+05:30',
      FEATURES_OFF: 'telehealth, pharmacy',
      PILOT_BRANCH_IDS: 'BR-AMP , BR-HTP',
      GRIEVANCE_OFFICER_NAME: 'A Person',
      GRIEVANCE_OFFICER_EMAIL: 'grievance@example.com',
    });
    expect(config).toMatchObject({
      minimumVersion: '1.2.0',
      maintenance: { startsAt: '2027-01-09T19:30:00.000Z', endsAt: '2027-01-09T21:30:00.000Z' },
      features: { telehealth: false, pharmacy: false, records: true },
      pilotBranchIds: ['BR-AMP', 'BR-HTP'],
      grievanceOfficer: { email: 'grievance@example.com', responseDays: 30 },
    });
  });

  it.each([
    { APP_MINIMUM_VERSION: '1.2' },
    { FEATURES_OFF: 'video' },
    { MAINTENANCE_STARTS_AT: 'tonight' },
    { MAINTENANCE_ENDS_AT: '2027-01-10T03:00:00Z' },
    { MAINTENANCE_STARTS_AT: '2027-01-10T03:00:00Z', MAINTENANCE_ENDS_AT: '2027-01-10T01:00:00Z' },
  ])('refuses %j', (env) => {
    expect(() => readConfig(env)).toThrow(Object.keys(env).at(-1));
  });
});
