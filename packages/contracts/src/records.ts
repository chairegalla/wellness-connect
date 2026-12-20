import { z } from 'zod';
import { branchSchema } from './branches';

/*
 * The medical records of the person named in the `X-Profile-Id` header.
 *
 * The documents are PDF files, not JSON: GET /v1/reports/:reportId/pdf,
 * /v1/prescriptions/:prescriptionId/pdf and /v1/visits/:visitId/discharge-summary.
 *
 * GET /v1/visits/:visitId/claim-documents is one PDF for claiming the money of a visit back from an
 * insurer: the bills, receipts, discharge summary, reports and prescriptions of those days. It
 * leaves out sensitive reports, so tell the patient. Error: CLAIM_PACK_NOT_AVAILABLE (409).
 *
 * Errors of every route with an ID: RECORD_NOT_FOUND (404). For documents also DOCUMENT_NOT_READY
 * (409), and REPORT_NOT_RELEASED (409) for a sensitive report that the doctor has not released.
 */

const isoTime = z.iso.datetime({ offset: true });

/** Who a record comes from, and where. */
const originShape = {
  /** Null when the doctor is no longer at the hospital. */
  doctor: z.object({ doctorId: z.string(), name: z.string(), specialty: z.string() }).nullable(),
  /** Null when the branch is no longer listed. */
  branch: branchSchema.pick({ branchId: true, name: true, city: true }).nullable(),
};

export const reportSummarySchema = z.object({
  reportId: z.string(),
  /** The name of the test. */
  title: z.string(),
  /**
   * `partial`: some results are still to come.
   * `awaiting-review`: a sensitive report that the ordering doctor has not released. Say that the
   * doctor will discuss it with the patient.
   * `collect-from-doctor`: a sensitive report, and the hospital system does not record releases.
   * It never becomes available in the app.
   */
  status: z.enum(['pending', 'partial', 'final', 'awaiting-review', 'collect-from-doctor']),
  collectedAt: isoTime,
  /** When the results should be there. Null when not known, or when nothing is still to come. */
  expectedAt: isoTime.nullable(),
  /** When it became final. */
  reportedAt: isoTime.nullable(),
  /** Whether there is a PDF to download. */
  canDownload: z.boolean(),
  /** A sensitive report, now released: ask for the fingerprint or PIN before opening it. */
  needsUnlock: z.boolean(),
  /** The `doctor` is the one who ordered it. */
  ...originShape,
});

/** Response of GET /v1/reports, newest first. */
export const reportListSchema = z.array(reportSummarySchema);

export const reportResultSchema = z.object({
  name: z.string(),
  value: z.string(),
  unit: z.string().nullable(),
  referenceRange: z.string().nullable(),
  /**
   * Everything but `normal` is out of range; `abnormal` is for results without a number. Null when
   * the lab did not judge it, which does not mean that it is normal.
   */
  flag: z.enum(['normal', 'low', 'high', 'critical', 'abnormal']).nullable(),
});

/** Response of GET /v1/reports/:reportId. Only `partial` and `final` reports have results. */
export const reportSchema = reportSummarySchema.extend({ results: z.array(reportResultSchema) });

export const prescriptionSummarySchema = z.object({
  prescriptionId: z.string(),
  issuedAt: isoTime,
  medicineNames: z.array(z.string()),
  /** Whether to offer "Order from pharmacy": at least one medicine can be ordered again. */
  canOrder: z.boolean(),
  ...originShape,
});

/** Response of GET /v1/prescriptions, newest first. */
export const prescriptionListSchema = z.array(prescriptionSummarySchema);

/** Response of GET /v1/prescriptions/:prescriptionId. */
export const prescriptionSchema = prescriptionSummarySchema.extend({
  items: z.array(
    z.object({
      itemId: z.string(),
      medicineName: z.string(),
      dose: z.string(),
      frequency: z.string(),
      /** Null when the doctor set no end. */
      durationDays: z.number().nullable(),
      instructions: z.string().nullable(),
      refillable: z.boolean(),
    }),
  ),
});

export const visitSummarySchema = z.object({
  visitId: z.string(),
  type: z.enum(['outpatient', 'inpatient', 'teleconsultation']),
  startedAt: isoTime,
  /** Null while the patient is still admitted. */
  endedAt: isoTime.nullable(),
  /** Whether there is a discharge summary to download. */
  hasDischargeSummary: z.boolean(),
  ...originShape,
});

/** Response of GET /v1/visits, newest first. */
export const visitListSchema = z.array(visitSummarySchema);

/** Response of GET /v1/visits/:visitId. */
export const visitSchema = visitSummarySchema.extend({
  /** What the hospital wrote for the patient about it. */
  summary: z.string().nullable(),
  /**
   * Whether to offer the claim documents: the visit is over and paid, and no insurer covered any of
   * it. Also false while the billing system cannot be reached.
   */
  hasClaimDocuments: z.boolean(),
});

export type ReportSummary = z.infer<typeof reportSummarySchema>;
export type Report = z.infer<typeof reportSchema>;
export type ReportResult = z.infer<typeof reportResultSchema>;
export type PrescriptionSummary = z.infer<typeof prescriptionSummarySchema>;
export type Prescription = z.infer<typeof prescriptionSchema>;
export type VisitSummary = z.infer<typeof visitSummarySchema>;
export type Visit = z.infer<typeof visitSchema>;
