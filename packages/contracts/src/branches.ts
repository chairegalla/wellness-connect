import { z } from 'zod';

export const branchSchema = z.object({
  branchId: z.string(),
  name: z.string(),
  city: z.string(),
  address: z.string(),
  phone: z.string(),
  emergencyPhone: z.string(),
  /** Null when the exact place is not known: look up the address in the maps app instead. */
  mapLocation: z.object({ latitude: z.number(), longitude: z.number() }).nullable(),
  departments: z.array(z.string()),
});

/** Response of GET /v1/branches. */
export const branchListSchema = z.array(branchSchema);

export type Branch = z.infer<typeof branchSchema>;
