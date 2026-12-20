import { z } from 'zod';

export const PROBLEM_TOPICS = [
  'appointments',
  'records',
  'payments',
  'medicines',
  'insurance',
  'family',
  'sign-in',
  'other',
] as const;
export const PROBLEM_KINDS = ['does-not-work', 'wrong-information', 'hard-to-use', 'idea'] as const;

/**
 * Body of POST /v1/problem-reports. There is no free text on purpose: patients would write about
 * their health in it, and a report may not hold any health data. Other fields are refused.
 */
export const newProblemReportSchema = z.strictObject({
  /** A new UUID from the phone. Sending the same one again does not report the problem twice. */
  id: z.uuid().toLowerCase(),
  topic: z.enum(PROBLEM_TOPICS),
  kind: z.enum(PROBLEM_KINDS),
  appVersion: z.string().regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/),
  deviceModel: z.string().trim().min(1).max(100),
  platform: z.enum(['ANDROID', 'IOS']),
});

/** Its answer. The patient names the reference when asking the hospital about the report. */
export const problemReportSchema = z.object({ reference: z.string() });

export type NewProblemReport = z.infer<typeof newProblemReportSchema>;
export type ProblemReport = z.infer<typeof problemReportSchema>;
