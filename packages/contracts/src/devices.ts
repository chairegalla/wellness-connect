import { z } from 'zod';

/*
 * The devices that are signed in to the account, whichever profile is active:
 *
 * GET    /v1/account/devices          DeviceList, the one that was used last first
 * DELETE /v1/account/devices/:id      204. Signs it out at once: its next request gets a 401.
 *
 * Error: DEVICE_NOT_FOUND (404).
 *
 * A sign-in on a new device sends a message that opens `/devices`.
 */

export const signedInDeviceSchema = z.object({
  id: z.string(),
  /** As the phone calls itself, for example "Pixel 9". */
  model: z.string(),
  platform: z.enum(['android', 'ios']),
  /** Roughly, for example "Hyderabad, IN". Null when it is not known. */
  location: z.string().nullable(),
  signedInAt: z.iso.datetime(),
  /** To within about 15 minutes. */
  lastActiveAt: z.iso.datetime(),
  /** The one that asks. Use POST /v1/auth/sign-out for it. */
  isCurrent: z.boolean(),
});

export const deviceListSchema = z.object({ devices: z.array(signedInDeviceSchema) });

export type SignedInDevice = z.infer<typeof signedInDeviceSchema>;
