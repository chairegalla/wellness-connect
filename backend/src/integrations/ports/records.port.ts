import type { DocumentFile, IsoDateTime } from './common.js';

export interface LabResult {
  name: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  flag?: 'normal' | 'low' | 'high' | 'critical';
}

export interface LabReport {
  reportId: string;
  patientId: string;
  branchId: string;
  title: string;
  /** Used to decide whether the report is on the sensitive list (design decision 13). */
  category: string;
  orderedByDoctorId: string;
  collectedAt: IsoDateTime;
  reportedAt?: IsoDateTime;
  status: 'pending' | 'final';
  /** The ordering doctor's release flag; `null` when the HIS does not record one. */
  releasedToPatient: boolean | null;
  results: LabResult[];
}

export interface PrescriptionItem {
  medicineName: string;
  dose: string;
  frequency: string;
  durationDays?: number;
  instructions?: string;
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
  summary?: string;
}

/** Clinical records read from the HIS. They are not copied into the app's database. */
export abstract class RecordsPort {
  abstract listReports(patientId: string): Promise<LabReport[]>;

  abstract getReport(reportId: string): Promise<LabReport | null>;

  abstract getReportPdf(reportId: string): Promise<DocumentFile>;

  abstract listPrescriptions(patientId: string): Promise<Prescription[]>;

  abstract getPrescription(prescriptionId: string): Promise<Prescription | null>;

  abstract listVisits(patientId: string): Promise<Visit[]>;
}
