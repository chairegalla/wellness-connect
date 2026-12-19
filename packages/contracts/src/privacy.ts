import { z } from 'zod';

/** Response of GET /v1/account/consents: every consent the patient has given, newest first. */
export const consentListSchema = z.array(
  z.object({
    id: z.string(),
    /** For example TERMS_OF_USE. A type that the app does not know yet is not an error. */
    type: z.string(),
    textVersion: z.string(),
    grantedAt: z.string(),
    withdrawnAt: z.string().nullable(),
    /** The family member it is about. Null when it is about the patient. */
    personName: z.string().nullable(),
  }),
);

/** Response of GET and POST /v1/account/export: the current copy of the patient's data, if any. */
export const dataExportSchema = z.object({
  export: z
    .object({
      id: z.string(),
      status: z.enum(['preparing', 'ready']),
      readyBy: z.string(),
      expiresAt: z.string().nullable(),
    })
    .nullable(),
});

/** Response of POST /v1/account/export/:id/download. */
export const downloadLinkSchema = z.object({
  /** Absolute, or relative to the API's own address. */
  url: z.string(),
  expiresInSeconds: z.number(),
});

export type ConsentItem = z.infer<typeof consentListSchema>[number];
export type DataExport = NonNullable<z.infer<typeof dataExportSchema>['export']>;
