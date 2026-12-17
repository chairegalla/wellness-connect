import { z } from 'zod';

/** Response of GET /health. */
export const healthStatusSchema = z.object({
  status: z.literal('ok'),
  uptimeSeconds: z.number().int().nonnegative(),
});

export type HealthStatus = z.infer<typeof healthStatusSchema>;
