import { z } from 'zod';

export const branchSchema = z.object({
  branchId: z.string(),
  name: z.string(),
  city: z.string(),
  address: z.string(),
  phone: z.string(),
  emergencyPhone: z.string(),
});

/** Response of GET /v1/branches. */
export const branchListSchema = z.array(branchSchema);

export type Branch = z.infer<typeof branchSchema>;
