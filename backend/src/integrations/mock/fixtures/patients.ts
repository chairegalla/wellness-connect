import type { AdvanceDeposit, Bill, BillLine } from '../../ports/billing.port.js';
import type { HisPatient } from '../../ports/his-patient.port.js';
import type { LabReport, Prescription, Visit } from '../../ports/records.port.js';
import type { HisAppointment } from '../../ports/scheduling.port.js';
import {
  addMinutes,
  birthDateForAge,
  istDateTime,
  nextDayOffset,
  type ClockTime,
} from './clock.js';
import { BRANCH, HOSPITAL_GSTIN } from './organisation.js';

// All people here are made up. The Rao family covers the family-profile cases.

export const PATIENT = {
  /** The main test account holder. */
  lakshmi: 'MRN-100001',
  /** Her husband: an adult who must consent to being linked. */
  venkat: 'MRN-100002',
  /** Their son, a dependent child. */
  aarav: 'MRN-100003',
  /** Their daughter, who turns 18 in 20 days. */
  diya: 'MRN-100004',
  /** Lakshmi's mother, a senior currently admitted as an inpatient. */
  kamala: 'MRN-100005',
  /** A patient at the Begumpet branch, in no family. */
  arun: 'MRN-200001',
  /** Two HIS records with the same mobile and date of birth, a duplicate the linking flow must handle. */
  meenakshiA: 'MRN-300001',
  meenakshiB: 'MRN-300002',
} as const;

export function buildPatients(now: Date): HisPatient[] {
  const { ameerpet: AMP, begumpet: BEG, nizamabad: NZB } = BRANCH;
  return [
    {
      patientId: PATIENT.lakshmi,
      fullName: 'Lakshmi Prasanna Rao',
      dateOfBirth: '1986-03-14',
      sex: 'female',
      mobile: '+919000000001',
      registeredBranchId: AMP,
    },
    {
      patientId: PATIENT.venkat,
      fullName: 'Venkat Rao',
      dateOfBirth: '1983-11-02',
      sex: 'male',
      mobile: '+919000000002',
      registeredBranchId: AMP,
    },
    {
      patientId: PATIENT.aarav,
      fullName: 'Aarav Rao',
      dateOfBirth: '2015-06-20',
      sex: 'male',
      mobile: '+919000000001',
      registeredBranchId: AMP,
    },
    {
      patientId: PATIENT.diya,
      fullName: 'Diya Rao',
      dateOfBirth: birthDateForAge(now, 18, 20),
      sex: 'female',
      mobile: '+919000000001',
      registeredBranchId: AMP,
    },
    {
      patientId: PATIENT.kamala,
      fullName: 'Kamala Devi',
      dateOfBirth: '1952-08-09',
      sex: 'female',
      mobile: '+919000000005',
      registeredBranchId: AMP,
    },
    {
      patientId: PATIENT.arun,
      fullName: 'Arun Kumar',
      dateOfBirth: '1990-01-25',
      sex: 'male',
      mobile: '+919000000011',
      registeredBranchId: BEG,
    },
    {
      patientId: PATIENT.meenakshiA,
      fullName: 'Meenakshi Sundaram',
      dateOfBirth: '1978-07-30',
      sex: 'female',
      mobile: '+919000000021',
      registeredBranchId: NZB,
    },
    {
      patientId: PATIENT.meenakshiB,
      fullName: 'Meenakshi S',
      dateOfBirth: '1978-07-30',
      sex: 'female',
      mobile: '+919000000021',
      registeredBranchId: NZB,
    },
  ];
}

const MONDAY_TO_SATURDAY = [1, 2, 3, 4, 5, 6];
const VIDEO_DAYS = [1, 3, 5];

function appointment(
  now: Date,
  fields: Omit<HisAppointment, 'startsAt' | 'endsAt'>,
  day: number,
  time: ClockTime,
): HisAppointment {
  return {
    ...fields,
    startsAt: istDateTime(now, day, time),
    endsAt: istDateTime(now, day, addMinutes(time, 15)),
  };
}

/** Upcoming appointments sit on generated slots, so those slots show as taken. */
export function buildAppointments(now: Date): HisAppointment[] {
  const AMP = BRANCH.ameerpet;
  const inPersonDay = nextDayOffset(now, 2, MONDAY_TO_SATURDAY);
  const videoDay = nextDayOffset(now, 1, VIDEO_DAYS);
  const cancelledDay = nextDayOffset(now, 3, MONDAY_TO_SATURDAY);
  return [
    appointment(
      now,
      {
        appointmentId: 'AP-7001',
        patientId: PATIENT.lakshmi,
        doctorId: 'DR-022',
        branchId: AMP,
        mode: 'in-person',
        status: 'booked',
      },
      inPersonDay,
      '09:30',
    ),
    appointment(
      now,
      {
        appointmentId: 'AP-7002',
        patientId: PATIENT.lakshmi,
        doctorId: 'DR-016',
        branchId: AMP,
        mode: 'video',
        status: 'booked',
      },
      videoDay,
      '18:00',
    ),
    appointment(
      now,
      {
        appointmentId: 'AP-7003',
        patientId: PATIENT.lakshmi,
        doctorId: 'DR-004',
        branchId: AMP,
        mode: 'in-person',
        status: 'cancelled',
        hospitalChange: {
          kind: 'cancelled',
          reason: 'doctor-unavailable',
          changedAt: new Date(now.getTime() - 60 * 60_000).toISOString(),
        },
      },
      cancelledDay,
      '10:00',
    ),
    appointment(
      now,
      {
        appointmentId: 'AP-7004',
        patientId: PATIENT.lakshmi,
        doctorId: 'DR-001',
        branchId: AMP,
        mode: 'in-person',
        status: 'completed',
      },
      -30,
      '10:00',
    ),
    appointment(
      now,
      {
        appointmentId: 'AP-7005',
        patientId: PATIENT.aarav,
        doctorId: 'DR-007',
        branchId: AMP,
        mode: 'in-person',
        status: 'no-show',
      },
      -10,
      '11:15',
    ),
    appointment(
      now,
      {
        appointmentId: 'AP-7006',
        patientId: PATIENT.kamala,
        doctorId: 'DR-001',
        branchId: AMP,
        mode: 'in-person',
        status: 'checked-in',
        queueNumber: 7,
      },
      0,
      '11:00',
    ),
  ];
}

export function buildReports(now: Date): LabReport[] {
  const AMP = BRANCH.ameerpet;
  const reports: Omit<LabReport, 'changedAt'>[] = [
    {
      reportId: 'RPT-1001',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      title: 'Complete Blood Count',
      category: 'haematology',
      orderedByDoctorId: 'DR-001',
      collectedAt: istDateTime(now, -30, '10:30'),
      reportedAt: istDateTime(now, -30, '16:00'),
      status: 'final',
      releasedToPatient: true,
      results: [
        {
          name: 'Haemoglobin',
          value: '12.8',
          unit: 'g/dL',
          referenceRange: '12.0–15.5',
          flag: 'normal',
        },
        {
          name: 'Total white cell count',
          value: '7.2',
          unit: '×10³/µL',
          referenceRange: '4.0–11.0',
          flag: 'normal',
        },
        {
          name: 'Platelet count',
          value: '250',
          unit: '×10³/µL',
          referenceRange: '150–410',
          flag: 'normal',
        },
      ],
    },
    {
      reportId: 'RPT-1002',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      title: 'Lipid Profile',
      category: 'biochemistry',
      orderedByDoctorId: 'DR-001',
      collectedAt: istDateTime(now, -30, '10:30'),
      reportedAt: istDateTime(now, -29, '12:00'),
      status: 'final',
      releasedToPatient: true,
      results: [
        {
          name: 'Total cholesterol',
          value: '232',
          unit: 'mg/dL',
          referenceRange: '< 200',
          flag: 'high',
        },
        {
          name: 'LDL cholesterol',
          value: '152',
          unit: 'mg/dL',
          referenceRange: '< 100',
          flag: 'high',
        },
        {
          name: 'HDL cholesterol',
          value: '44',
          unit: 'mg/dL',
          referenceRange: '> 40',
          flag: 'normal',
        },
        {
          name: 'Triglycerides',
          value: '180',
          unit: 'mg/dL',
          referenceRange: '< 150',
          flag: 'high',
        },
      ],
    },
    {
      reportId: 'RPT-1003',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      title: 'HbA1c',
      category: 'biochemistry',
      orderedByDoctorId: 'DR-022',
      collectedAt: istDateTime(now, -5, '08:45'),
      reportedAt: istDateTime(now, -4, '11:00'),
      status: 'final',
      releasedToPatient: true,
      results: [{ name: 'HbA1c', value: '6.9', unit: '%', referenceRange: '< 5.7', flag: 'high' }],
    },
    {
      reportId: 'RPT-1004',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      title: 'Thyroid Profile',
      category: 'biochemistry',
      orderedByDoctorId: 'DR-022',
      collectedAt: istDateTime(now, -1, '08:45'),
      expectedAt: istDateTime(now, 1, '18:00'),
      status: 'pending',
      releasedToPatient: true,
      results: [],
    },
    {
      // A sensitive report the doctor has not released yet: the app must hold back the result.
      reportId: 'RPT-1005',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      title: 'Breast Biopsy',
      category: 'histopathology',
      orderedByDoctorId: 'DR-010',
      collectedAt: istDateTime(now, -7, '12:00'),
      reportedAt: istDateTime(now, -2, '17:00'),
      status: 'final',
      releasedToPatient: false,
      results: [{ name: 'Histopathology impression', value: 'See full report' }],
    },
    {
      reportId: 'RPT-1101',
      patientId: PATIENT.aarav,
      branchId: AMP,
      title: 'Complete Blood Count',
      category: 'haematology',
      orderedByDoctorId: 'DR-007',
      collectedAt: istDateTime(now, -40, '09:30'),
      reportedAt: istDateTime(now, -40, '15:00'),
      status: 'final',
      releasedToPatient: true,
      results: [
        {
          name: 'Haemoglobin',
          value: '12.1',
          unit: 'g/dL',
          referenceRange: '11.5–15.5',
          flag: 'normal',
        },
      ],
    },
    {
      reportId: 'RPT-1201',
      patientId: PATIENT.kamala,
      branchId: AMP,
      title: 'Serum Creatinine',
      category: 'biochemistry',
      orderedByDoctorId: 'DR-028',
      collectedAt: istDateTime(now, -2, '07:00'),
      reportedAt: istDateTime(now, -2, '13:00'),
      status: 'final',
      releasedToPatient: true,
      results: [
        {
          name: 'Creatinine',
          value: '1.6',
          unit: 'mg/dL',
          referenceRange: '0.6–1.1',
          flag: 'high',
        },
      ],
    },
  ];
  return reports.map((report) => ({
    ...report,
    changedAt: report.reportedAt ?? report.collectedAt,
  }));
}

export function buildPrescriptions(now: Date): Prescription[] {
  const AMP = BRANCH.ameerpet;
  return [
    {
      prescriptionId: 'RX-5001',
      patientId: PATIENT.lakshmi,
      doctorId: 'DR-022',
      branchId: AMP,
      issuedAt: istDateTime(now, -60, '10:20'),
      items: [
        {
          itemId: '1',
          medicineName: 'Metformin 500 mg',
          ingredients: ['Metformin'],
          dose: '1 tablet',
          frequency: 'Twice a day',
          timing: ['morning', 'night'],
          durationDays: 90,
          instructions: 'After meals',
          refillable: true,
        },
        {
          itemId: '2',
          medicineName: 'Atorvastatin 10 mg',
          ingredients: ['Atorvastatin'],
          dose: '1 tablet',
          frequency: 'Once a day',
          timing: ['night'],
          durationDays: 90,
          instructions: 'At night',
          refillable: true,
        },
      ],
    },
    {
      prescriptionId: 'RX-5002',
      patientId: PATIENT.lakshmi,
      doctorId: 'DR-001',
      branchId: AMP,
      issuedAt: istDateTime(now, -30, '10:20'),
      items: [
        {
          itemId: '1',
          medicineName: 'Paracetamol 650 mg',
          ingredients: ['Paracetamol'],
          dose: '1 tablet',
          frequency: 'Up to 3 times a day when needed',
          timing: [],
          durationDays: 5,
          refillable: false,
        },
        {
          itemId: '2',
          medicineName: 'Cetirizine 10 mg',
          ingredients: ['Cetirizine'],
          dose: '1 tablet',
          frequency: 'Once a day',
          timing: ['night'],
          durationDays: 5,
          instructions: 'At night',
          refillable: false,
        },
      ],
    },
    {
      prescriptionId: 'RX-5101',
      patientId: PATIENT.aarav,
      doctorId: 'DR-007',
      branchId: AMP,
      issuedAt: istDateTime(now, -40, '11:40'),
      items: [
        {
          itemId: '1',
          medicineName: 'Amoxicillin oral suspension 250 mg/5 ml',
          ingredients: ['Amoxicillin'],
          dose: '5 ml',
          frequency: 'Three times a day',
          timing: ['morning', 'afternoon', 'night'],
          durationDays: 7,
          refillable: false,
        },
      ],
    },
  ];
}

export const ADMISSION_ID = 'ADM-7001';

export function buildVisits(now: Date): Visit[] {
  const AMP = BRANCH.ameerpet;
  return [
    {
      visitId: 'V-9001',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      doctorId: 'DR-001',
      type: 'outpatient',
      startedAt: istDateTime(now, -30, '10:00'),
      endedAt: istDateTime(now, -30, '10:20'),
      summary: 'Fever and sore throat. Viral illness; rest and fluids.',
      hasDischargeSummary: false,
    },
    {
      visitId: 'V-9002',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      doctorId: 'DR-022',
      type: 'outpatient',
      startedAt: istDateTime(now, -60, '10:00'),
      endedAt: istDateTime(now, -60, '10:20'),
      summary: 'Diabetes review. Continue current medicines.',
      hasDischargeSummary: false,
    },
    {
      visitId: 'ADM-7000',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      doctorId: 'DR-001',
      type: 'inpatient',
      startedAt: istDateTime(now, -200, '21:30'),
      endedAt: istDateTime(now, -197, '12:00'),
      summary: 'Treated for dengue fever.',
      hasDischargeSummary: true,
    },
    {
      visitId: ADMISSION_ID,
      patientId: PATIENT.kamala,
      branchId: AMP,
      doctorId: 'DR-028',
      type: 'inpatient',
      startedAt: istDateTime(now, -3, '22:15'),
      summary: 'Admitted with pneumonia.',
      hasDischargeSummary: false,
    },
  ];
}

export function buildBill({
  deposits = [],
  ...fields
}: Omit<Bill, 'totalPaise' | 'balancePaise' | 'gstin' | 'status' | 'deposits'> &
  Partial<Pick<Bill, 'deposits'>>): Bill {
  const totalPaise = fields.lines.reduce((sum, line) => sum + line.amountPaise + line.gstPaise, 0);
  const depositsPaise = deposits.reduce((sum, { amountPaise }) => sum + amountPaise, 0);
  const balancePaise = totalPaise - fields.insuranceCoveredPaise - depositsPaise - fields.paidPaise;
  const status: Bill['status'] =
    balancePaise <= 0 ? 'paid' : fields.paidPaise > 0 ? 'part-paid' : 'open';
  return {
    ...fields,
    deposits,
    gstin: HOSPITAL_GSTIN,
    totalPaise,
    balancePaise,
    status,
  };
}

// Consultations and diagnostics are GST-exempt healthcare services; medicines carry GST.
function exempt(description: string, amountPaise: number): BillLine {
  return { description, amountPaise, gstPercent: 0, gstPaise: 0, hsnCode: '9993' };
}

function medicine(description: string, amountPaise: number): BillLine {
  const gstPaise = Math.round(amountPaise * 0.12);
  return { description, amountPaise, gstPercent: 12, gstPaise, hsnCode: '3004' };
}

export const INPATIENT_LINES = [
  exempt('Room charges (3 days)', 1_350_000),
  exempt('Pulmonology consultations', 270_000),
  exempt('Investigations', 380_000),
  medicine('Medicines and consumables', 420_000),
];

export function buildBills(now: Date): Bill[] {
  const AMP = BRANCH.ameerpet;
  return [
    buildBill({
      billId: 'BILL-8001',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      kind: 'outpatient',
      issuedAt: istDateTime(now, -30, '10:25'),
      lines: [exempt('Consultation – General Medicine', 60_000)],
      insuranceCoveredPaise: 0,
      paidPaise: 60_000,
    }),
    buildBill({
      billId: 'BILL-8002',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      kind: 'lab',
      issuedAt: istDateTime(now, -5, '08:40'),
      lines: [
        exempt('Complete Blood Count', 40_000),
        exempt('Lipid Profile', 80_000),
        exempt('HbA1c', 55_000),
      ],
      insuranceCoveredPaise: 0,
      paidPaise: 0,
    }),
    buildBill({
      billId: 'BILL-8003',
      patientId: PATIENT.kamala,
      branchId: AMP,
      kind: 'inpatient',
      // The final bill of an earlier stay.
      admissionId: 'ADM-6901',
      issuedAt: istDateTime(now, -90, '08:00'),
      lines: INPATIENT_LINES,
      insuranceCoveredPaise: 1_500_000,
      deposits: [{ depositId: 'DEP-5901', amountPaise: 500_000 }],
      paidPaise: 0,
    }),
    buildBill({
      billId: 'BILL-8004',
      patientId: PATIENT.lakshmi,
      branchId: AMP,
      kind: 'pharmacy',
      issuedAt: istDateTime(now, -30, '10:40'),
      lines: [
        medicine('Paracetamol 650 mg (15 tablets)', 2_857),
        medicine('Cetirizine 10 mg (10 tablets)', 2_232),
      ],
      insuranceCoveredPaise: 0,
      paidPaise: 5_700,
    }),
  ];
}

export function buildDeposits(now: Date): AdvanceDeposit[] {
  return [
    {
      depositId: 'DEP-6001',
      patientId: PATIENT.kamala,
      branchId: BRANCH.ameerpet,
      admissionId: ADMISSION_ID,
      admittedAt: istDateTime(now, -3, '22:15'),
      requestedAt: istDateTime(now, -2, '09:00'),
      requestedPaise: 1_000_000,
      paidPaise: 500_000,
      dueAt: istDateTime(now, 2, '18:00'),
      status: 'open',
    },
  ];
}
