import type { DocumentFile, IsoDateTime } from './common.js';

export interface LabResult {
  name: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  /** The lab's own judgement. `abnormal` is for results without a number. */
  flag?: 'normal' | 'low' | 'high' | 'critical' | 'abnormal';
}

export interface LabReport {
  reportId: string;
  patientId: string;
  branchId: string;
  title: string;
  /**
   * Used to decide whether the report is on the sensitive list (design decision 13). It must tell
   * an HIV test or a biopsy apart from other tests. Leave it empty if the HIS does not know it.
   */
  category: string;
  orderedByDoctorId: string;
  collectedAt: IsoDateTime;
  /** When the results should be there. Absent when the HIS does not say. */
  expectedAt?: IsoDateTime;
  /** When it became final. A later correction does not change it. */
  reportedAt?: IsoDateTime;
  /** `partial` means that some results are still to come. */
  status: 'pending' | 'partial' | 'final';
  /** The ordering doctor's release flag; `null` when the HIS does not record one. */
  releasedToPatient: boolean | null;
  /** When the doctor released it. Absent when the HIS does not record the time. */
  releasedAt?: IsoDateTime;
  /** The last change of any kind, such as a new status or a release. */
  changedAt: IsoDateTime;
  results: LabResult[];
}

/** Without the results: finding out that a report is ready does not need them. */
export type LabReportChange = Omit<LabReport, 'results'>;

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';

export interface PrescriptionItem {
  /** Never changes within the prescription, not even when its items are reordered. */
  itemId: string;
  medicineName: string;
  /** The generic names, for the allergy check. Empty when the HIS does not know them. */
  ingredients: string[];
  dose: string;
  frequency: string;
  /** When to take it each day. Empty for "when needed", and when the HIS does not say. */
  timing: DayPart[];
  durationDays?: number;
  instructions?: string;
  /** Whether the patient may order it again from the pharmacy. */
  refillable: boolean;
}

export interface Prescription {
  prescriptionId: string;
  patientId: string;
  doctorId: string;
  branchId: string;
  issuedAt: IsoDateTime;
  items: PrescriptionItem[];
}

export interface Visit {
  visitId: string;
  patientId: string;
  branchId: string;
  doctorId: string;
  type: 'outpatient' | 'inpatient' | 'teleconsultation';
  startedAt: IsoDateTime;
  endedAt?: IsoDateTime;
  /** Text written for the patient. Never the doctor's internal notes. */
  summary?: string;
  /** Whether a signed discharge summary can be downloaded. */
  hasDischargeSummary: boolean;
}

/** What the doctor wrote down about a video consultation. */
export interface NewConsultation {
  /** Our own ID for it. */
  reference: string;
  appointmentId: string;
  patientId: string;
  doctorId: string;
  branchId: string;
  startedAt: IsoDateTime;
  endedAt: IsoDateTime;
  /** Text written for the patient. */
  summary: string;
  /** The e-prescription. Empty when the doctor prescribes nothing. */
  medicines: Omit<PrescriptionItem, 'itemId'>[];
}

/** Clinical records in the HIS. They are not copied into the app's database. */
export abstract class RecordsPort {
  abstract listReports(patientId: string): Promise<LabReport[]>;

  abstract getReport(reportId: string): Promise<LabReport | null>;

  /**
   * The reports of all patients that changed at or after this time, in any order. Used to find
   * out that one became final or was released.
   */
  abstract listReportChanges(since: IsoDateTime): Promise<LabReportChange[]>;

  /** Throws `NOT_FOUND` when there is no document, like the other two. */
  abstract getReportPdf(reportId: string): Promise<DocumentFile>;

  abstract listPrescriptions(patientId: string): Promise<Prescription[]>;

  abstract getPrescription(prescriptionId: string): Promise<Prescription | null>;

  abstract getPrescriptionPdf(prescriptionId: string): Promise<DocumentFile>;

  abstract listVisits(patientId: string): Promise<Visit[]>;

  abstract getVisit(visitId: string): Promise<Visit | null>;

  abstract getDischargeSummaryPdf(visitId: string): Promise<DocumentFile>;

  /**
   * Adds the visit and the prescription to the patient's records. The same `reference` again gives
   * the first ones and changes nothing.
   */
  abstract saveConsultation(
    consultation: NewConsultation,
  ): Promise<{ visitId: string; prescriptionId: string | null }>;
}
