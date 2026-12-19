import { z } from 'zod';

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

/** Response of GET and PATCH /v1/profile: the person named in the `X-Profile-Id` header. */
export const profileSchema = z.object({
  id: z.string(),
  hisPatientId: z.string(),
  fullName: z.string(),
  dateOfBirth: z.iso.date(),
  gender: z.enum(['female', 'male', 'other']),
  mobile: z.string().nullable(),
  email: z.string().nullable(),
  address: z.string().nullable(),
  bloodGroup: z.enum(BLOOD_GROUPS).nullable(),
  allergies: z.array(z.string()),
  emergencyContact: z
    .object({ name: z.string(), mobile: z.string(), relationship: z.string() })
    .nullable(),
});

/** Response of GET /v1/account/deletion: what deleting the account would affect. */
export const deletionSummarySchema = z.object({
  upcomingAppointments: z.array(
    z.object({
      appointmentId: z.string(),
      branchId: z.string(),
      mode: z.string(),
      startsAt: z.string(),
    }),
  ),
  openOrders: z.array(z.object({ orderId: z.string(), status: z.string(), placedAt: z.string() })),
  familyProfiles: z.array(z.object({ id: z.string(), fullName: z.string() })),
});

export type Profile = z.infer<typeof profileSchema>;
/** Body of PATCH /v1/profile. Fields that are left out stay as they are, and `null` clears one. */
export type ProfileUpdate = Partial<
  Pick<Profile, 'email' | 'address' | 'bloodGroup' | 'allergies' | 'emergencyContact'>
>;
export type DeletionSummary = z.infer<typeof deletionSummarySchema>;
