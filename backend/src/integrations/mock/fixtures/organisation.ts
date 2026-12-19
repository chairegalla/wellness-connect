import type { Branch, ConsultationMode, Doctor, Slot } from '../../ports/scheduling.port.js';
import { addMinutes, istDate, istDateTime, istWeekday, type ClockTime } from './clock.js';

// The branches are the hospital's own. Their IDs, phone numbers and GST number, and every doctor,
// are made up for local development and tests.

export const BRANCH = {
  ameerpet: 'BR-AMP',
  begumpet: 'BR-BEG',
  hastinapuram: 'BR-HTP',
  kompally: 'BR-KMP',
  leelaNagar: 'BR-LLN',
  nizamabad: 'BR-NZB',
  sangareddy: 'BR-SGR',
} as const;

const BRANCH_DETAILS: Omit<Branch, 'mapLocation' | 'departments'>[] = [
  {
    branchId: BRANCH.ameerpet,
    name: 'Wellness Hospitals - Ameerpet',
    city: 'Hyderabad',
    address: 'Opposite Lal Bungalow, Ameerpet, Hyderabad, Telangana 500016',
    phone: '+914000000100',
    emergencyPhone: '+914000000108',
  },
  {
    branchId: BRANCH.begumpet,
    name: 'Wellness Hospitals - Begumpet',
    city: 'Hyderabad',
    address:
      'Railway Station Road, opposite the Metro Station, Begumpet, Hyderabad, Telangana 500016',
    phone: '+914000000200',
    emergencyPhone: '+914000000208',
  },
  {
    branchId: BRANCH.hastinapuram,
    name: 'Wellness Hospitals - Hastinapuram',
    city: 'Hyderabad',
    address:
      'State Highway 19, opposite the RTC Bus Stop, Hastinapuram, Hyderabad, Telangana 500070',
    phone: '+914000000300',
    emergencyPhone: '+914000000308',
  },
  {
    branchId: BRANCH.kompally,
    name: 'Wellness Hospitals - Kompally',
    city: 'Hyderabad',
    address: 'Suchitra X Road, Petbasheerabad, Kompally, Hyderabad, Telangana 500067',
    phone: '+914000000400',
    emergencyPhone: '+914000000408',
  },
  {
    branchId: BRANCH.leelaNagar,
    name: 'Wellness Hospitals - Ameerpet, Leela Nagar',
    city: 'Hyderabad',
    address: 'Shyam Karan Road, Leela Nagar, Ameerpet, Hyderabad, Telangana 500016',
    phone: '+914000000700',
    emergencyPhone: '+914000000708',
  },
  {
    branchId: BRANCH.nizamabad,
    name: 'Wellness Hospitals - Nizamabad',
    city: 'Nizamabad',
    address: 'Opposite Rajiv Gandhi Auditorium, Khaleelwadi, Nizamabad, Telangana 503003',
    phone: '+914000000500',
    emergencyPhone: '+914000000508',
  },
  {
    branchId: BRANCH.sangareddy,
    name: 'Wellness Hospitals - Sangareddy',
    city: 'Sangareddy',
    address: 'Sangareddy X Road, Mumbai Highway, Sangareddy, Telangana 502295',
    phone: '+914000000600',
    emergencyPhone: '+914000000608',
  },
];

/** Printed on tax invoices. One number here, as every branch is in Telangana (state code 36). */
export const HOSPITAL_GSTIN = '36AAACW1234F1Z5';

const DOCTOR_LANGUAGES = [
  ['English', 'Hindi', 'Telugu'],
  ['English', 'Telugu'],
  ['English', 'Telugu', 'Urdu'],
];

const QUALIFICATIONS: Record<string, string[]> = {
  'General Medicine': ['MBBS', 'MD (General Medicine)'],
  Cardiology: ['MBBS', 'MD (General Medicine)', 'DM (Cardiology)'],
  Paediatrics: ['MBBS', 'MD (Paediatrics)'],
  'Obstetrics and Gynaecology': ['MBBS', 'MS (Obstetrics and Gynaecology)'],
  Orthopaedics: ['MBBS', 'MS (Orthopaedics)'],
  Dermatology: ['MBBS', 'MD (Dermatology)'],
  ENT: ['MBBS', 'MS (ENT)'],
  Endocrinology: ['MBBS', 'MD (General Medicine)', 'DM (Endocrinology)'],
  Neurology: ['MBBS', 'MD (General Medicine)', 'DM (Neurology)'],
  Pulmonology: ['MBBS', 'MD (Pulmonary Medicine)'],
};

type DoctorRow = [
  doctorId: string,
  name: string,
  gender: Doctor['gender'],
  experienceYears: number,
  specialty: string,
  /** The first branch is the doctor's main branch. */
  branchIds: string[],
  feeRupees: number,
  offersVideo: boolean,
];

const {
  ameerpet: AMP,
  begumpet: BEG,
  hastinapuram: HTP,
  kompally: KMP,
  leelaNagar: LLN,
  nizamabad: NZB,
  sangareddy: SGR,
} = BRANCH;

// 10 specialties with three doctors each: 30 doctors, at least five at every branch.
const DOCTOR_ROWS: DoctorRow[] = [
  ['DR-001', 'Dr. Ananya Rao', 'female', 12, 'General Medicine', [AMP, BEG], 600, true],
  ['DR-002', 'Dr. Vikram Shetty', 'male', 9, 'General Medicine', [BEG, LLN], 600, true],
  ['DR-003', 'Dr. Meena Krishnan', 'female', 21, 'General Medicine', [NZB], 500, true],
  ['DR-004', 'Dr. Arjun Reddy', 'male', 18, 'Cardiology', [AMP, HTP], 1200, true],
  ['DR-005', 'Dr. Kavitha Nair', 'female', 14, 'Cardiology', [KMP, SGR], 1200, false],
  ['DR-006', 'Dr. Suresh Iyer', 'male', 25, 'Cardiology', [SGR], 1100, true],
  ['DR-007', 'Dr. Priya Sharma', 'female', 11, 'Paediatrics', [AMP, LLN], 700, true],
  ['DR-008', 'Dr. Rahul Hegde', 'male', 7, 'Paediatrics', [BEG, LLN], 700, true],
  ['DR-009', 'Dr. Lakshmi Subramanian', 'female', 16, 'Paediatrics', [NZB], 650, false],
  [
    'DR-010',
    'Dr. Sneha Kulkarni',
    'female',
    13,
    'Obstetrics and Gynaecology',
    [AMP, HTP],
    900,
    true,
  ],
  ['DR-011', 'Dr. Deepa Gowda', 'female', 19, 'Obstetrics and Gynaecology', [KMP], 900, false],
  ['DR-012', 'Dr. Revathi Raman', 'female', 8, 'Obstetrics and Gynaecology', [SGR], 850, true],
  ['DR-013', 'Dr. Karthik Varma', 'male', 15, 'Orthopaedics', [AMP, LLN], 1000, false],
  ['DR-014', 'Dr. Manoj Patil', 'male', 10, 'Orthopaedics', [BEG, LLN], 1000, false],
  ['DR-015', 'Dr. Senthil Kumar', 'male', 22, 'Orthopaedics', [NZB], 950, false],
  ['DR-016', 'Dr. Nisha Agarwal', 'female', 6, 'Dermatology', [AMP, HTP], 800, true],
  ['DR-017', 'Dr. Pooja Menon', 'female', 12, 'Dermatology', [KMP], 800, true],
  ['DR-018', 'Dr. Divya Chandran', 'female', 9, 'Dermatology', [SGR], 750, true],
  ['DR-019', 'Dr. Ravi Teja', 'male', 17, 'ENT', [AMP, LLN], 700, false],
  ['DR-020', 'Dr. Shalini Bhat', 'female', 14, 'ENT', [BEG], 700, false],
  ['DR-021', 'Dr. Ganesh Murthy', 'male', 20, 'ENT', [NZB, BEG], 650, false],
  ['DR-022', 'Dr. Farah Siddiqui', 'female', 13, 'Endocrinology', [AMP, HTP], 1100, true],
  ['DR-023', 'Dr. Naveen Prasad', 'male', 8, 'Endocrinology', [KMP], 1100, true],
  ['DR-024', 'Dr. Aishwarya Venkatesh', 'female', 11, 'Endocrinology', [SGR], 1000, true],
  ['DR-025', 'Dr. Sanjay Gupta', 'male', 24, 'Neurology', [AMP, NZB], 1300, true],
  ['DR-026', 'Dr. Rohini Joshi', 'female', 16, 'Neurology', [BEG], 1300, false],
  ['DR-027', 'Dr. Prakash Pillai', 'male', 19, 'Neurology', [NZB], 1200, false],
  ['DR-028', 'Dr. Imran Khan', 'male', 10, 'Pulmonology', [AMP, HTP], 900, true],
  ['DR-029', 'Dr. Harish Rao', 'male', 15, 'Pulmonology', [KMP], 900, true],
  ['DR-030', 'Dr. Uma Sundaram', 'female', 23, 'Pulmonology', [SGR], 850, false],
];

/** A video consultation costs 80% of the in-person fee at the doctor's main branch. */
const VIDEO_FEE_SHARE = 0.8;

export const DOCTORS: Doctor[] = DOCTOR_ROWS.map(
  (
    [doctorId, name, gender, experienceYears, specialty, branchIds, feeRupees, offersVideo],
    index,
  ) => {
    const mainBranch = branchIds[0] as string;
    const inPersonFees = branchIds.map((branchId) => ({
      branchId,
      mode: 'in-person' as ConsultationMode,
      amountPaise: feeRupees * 100,
    }));
    const videoFees = offersVideo
      ? [
          {
            branchId: mainBranch,
            mode: 'video' as ConsultationMode,
            amountPaise: feeRupees * 100 * VIDEO_FEE_SHARE,
          },
        ]
      : [];
    return {
      doctorId,
      name,
      photoUrl: null,
      gender,
      specialty,
      qualifications: QUALIFICATIONS[specialty] ?? ['MBBS'],
      experienceYears,
      languages: DOCTOR_LANGUAGES[index % DOCTOR_LANGUAGES.length] ?? ['English'],
      branchIds,
      fees: [...inPersonFees, ...videoFees],
    };
  },
);

/**
 * The map locations are left empty rather than made up: a wrong one would send a patient to the
 * wrong place. A branch's departments are the specialties of the doctors who work there.
 */
export const BRANCHES: Branch[] = BRANCH_DETAILS.map((branch) => ({
  ...branch,
  mapLocation: null,
  departments: [
    ...new Set(
      DOCTORS.filter((doctor) => doctor.branchIds.includes(branch.branchId)).map(
        (doctor) => doctor.specialty,
      ),
    ),
  ].sort(),
}));

export const SLOT_MINUTES = 15;
export const SLOT_DAYS_AHEAD = 14;

interface Session {
  weekdays: number[];
  start: ClockTime;
  end: ClockTime;
  mode: ConsultationMode;
  branch: 'main' | 'second';
}

/**
 * Weekly timetable: the main branch every morning Monday to Saturday, a second branch on
 * Tuesday, Thursday and Saturday afternoons, and video in the evening on Monday, Wednesday and Friday.
 */
const SESSIONS: Session[] = [
  { weekdays: [1, 2, 3, 4, 5, 6], start: '09:00', end: '13:00', mode: 'in-person', branch: 'main' },
  { weekdays: [2, 4, 6], start: '14:00', end: '17:00', mode: 'in-person', branch: 'second' },
  { weekdays: [1, 3, 5], start: '18:00', end: '20:00', mode: 'video', branch: 'main' },
];

/** Bookable slots from tomorrow for the next 14 days, in time order for each doctor. */
export function buildSlots(now: Date): Slot[] {
  const slots: Slot[] = [];
  for (const doctor of DOCTORS) {
    const offersVideo = doctor.fees.some((fee) => fee.mode === 'video');
    for (let day = 1; day <= SLOT_DAYS_AHEAD; day += 1) {
      const weekday = istWeekday(now, day);
      for (const session of SESSIONS) {
        const branchId = session.branch === 'main' ? doctor.branchIds[0] : doctor.branchIds[1];
        if (!branchId || !session.weekdays.includes(weekday)) continue;
        if (session.mode === 'video' && !offersVideo) continue;
        for (let time = session.start; time < session.end; time = addMinutes(time, SLOT_MINUTES)) {
          slots.push({
            slotId: `SL-${doctor.doctorId}-${istDate(now, day).replaceAll('-', '')}-${time.replace(':', '')}`,
            doctorId: doctor.doctorId,
            branchId,
            mode: session.mode,
            startsAt: istDateTime(now, day, time),
            endsAt: istDateTime(now, day, addMinutes(time, SLOT_MINUTES)),
          });
        }
      }
    }
  }
  return slots;
}
