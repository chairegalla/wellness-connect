import { z } from 'zod';

const versionSchema = z.string().regex(/^\d+\.\d+\.\d+$/);

/** Response of GET /v1/app-config, which needs no sign-in. */
export const appConfigSchema = z.object({
  /** Older versions of the app can only show the update screen. */
  minimumVersion: versionSchema,
  /** Older versions suggest an update. */
  recommendedVersion: versionSchema,
  /** Planned maintenance, which may still be ahead. `endsAt` is null when the end is not known. */
  maintenance: z
    .object({
      startsAt: z.iso.datetime({ offset: true }),
      endsAt: z.iso.datetime({ offset: true }).nullable(),
    })
    .nullable(),
  /** The app hides a feature that is false. */
  features: z.object({
    telehealth: z.boolean(),
    payments: z.boolean(),
    records: z.boolean(),
    pharmacy: z.boolean(),
    medications: z.boolean(),
    insurance: z.boolean(),
  }),
  /** The branches of the pilot. Null when all of them take part. */
  pilotBranchIds: z.array(z.string()).nullable(),
  emergencyPhone: z.string().regex(/^\+?\d{3,15}$/),
  /** Who handles complaints about personal data. Null until the hospital has named someone. */
  grievanceOfficer: z
    .object({ name: z.string(), email: z.string(), responseDays: z.number() })
    .nullable(),
});

export type AppConfig = z.infer<typeof appConfigSchema>;
export type Feature = keyof AppConfig['features'];
