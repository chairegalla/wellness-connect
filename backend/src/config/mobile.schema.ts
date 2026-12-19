import { z } from 'zod';

/** The number of an account. Indian only: codes sent abroad are costly and a target for fraud. */
export const indianMobileSchema = z.string().regex(/^\+91[6-9]\d{9}$/);

export const otpCodeSchema = z.string().regex(/^\d{6}$/);
