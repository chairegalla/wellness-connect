import { Injectable } from '@nestjs/common';

/** Parts of the app that can be turned off without a new release of it. */
export const FEATURES = [
  'telehealth',
  'payments',
  'records',
  'pharmacy',
  'medications',
  'insurance',
] as const;

export type Feature = (typeof FEATURES)[number];

export interface AppConfig {
  minimumVersion: string;
  recommendedVersion: string;
  maintenance: { startsAt: string; endsAt: string | null } | null;
  features: Record<Feature, boolean>;
  pilotBranchIds: string[] | null;
  emergencyPhone: string;
  grievanceOfficer: { name: string; email: string; responseDays: number } | null;
}

/** What the running environment allows the app to do. Read once: a change needs a restart. */
@Injectable()
export class AppConfigService {
  private readonly config = readConfig(process.env);

  get(): AppConfig {
    return this.config;
  }

  isOn(feature: Feature): boolean {
    return this.config.features[feature];
  }

  /** During the pilot only some branches take part. Without a list, all of them do. */
  isOpenBranch(branchId: string): boolean {
    return this.config.pilotBranchIds?.includes(branchId) ?? true;
  }
}

/** Stops the backend at startup when a setting makes no sense. */
export function readConfig(env: Record<string, string | undefined>): AppConfig {
  const text = (name: string) => env[name]?.trim() || null;
  const list = (name: string) =>
    (text(name) ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  const version = (name: string) => {
    const value = text(name) ?? '0.0.0';
    if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error(`${name} must look like 1.2.3.`);
    return value;
  };
  const time = (name: string) => {
    const value = text(name);
    if (value === null) return null;
    if (Number.isNaN(Date.parse(value))) throw new Error(`${name} must be a date and time.`);
    return new Date(value).toISOString();
  };

  const turnedOff = list('FEATURES_OFF');
  const unknown = turnedOff.filter((name) => !(FEATURES as readonly string[]).includes(name));
  if (unknown.length > 0) throw new Error(`FEATURES_OFF has unknown names: ${unknown.join(', ')}.`);

  const startsAt = time('MAINTENANCE_STARTS_AT');
  const endsAt = time('MAINTENANCE_ENDS_AT');
  if (endsAt && (!startsAt || endsAt <= startsAt)) {
    throw new Error('MAINTENANCE_ENDS_AT needs an earlier MAINTENANCE_STARTS_AT.');
  }
  const emergencyPhone = text('EMERGENCY_PHONE') ?? '+919559551955';
  if (!/^\+?\d{3,15}$/.test(emergencyPhone)) {
    throw new Error('EMERGENCY_PHONE must have digits only, for example +919559551955.');
  }
  const pilotBranchIds = list('PILOT_BRANCH_IDS');
  const name = text('GRIEVANCE_OFFICER_NAME');
  const email = text('GRIEVANCE_OFFICER_EMAIL');
  return {
    minimumVersion: version('APP_MINIMUM_VERSION'),
    recommendedVersion: version('APP_RECOMMENDED_VERSION'),
    maintenance: startsAt ? { startsAt, endsAt } : null,
    features: Object.fromEntries(
      FEATURES.map((feature) => [feature, !turnedOff.includes(feature)]),
    ) as Record<Feature, boolean>,
    pilotBranchIds: pilotBranchIds.length > 0 ? pilotBranchIds : null,
    emergencyPhone,
    grievanceOfficer: name && email ? { name, email, responseDays: 30 } : null,
  };
}
