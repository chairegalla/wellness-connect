import type { Branch, ConsultationMode, Doctor, Slot } from '../../ports/scheduling.port.js';
import { addMinutes, istDate, istDateTime, istWeekday, type ClockTime } from './clock.js';

// All names, numbers and addresses here are made up for local development and tests.

export const BRANCH = { hyderabad: 'BR-HYD', bengaluru: 'BR-BLR', chennai: 'BR-CHN' } as const;

export const BRANCHES: Branch[] = [
  {
    branchId: BRANCH.hyderabad,
    name: 'Wellness Hospital, Banjara Hills',
    city: 'Hyderabad',
    address: 'Road No. 12, Banjara Hills, Hyderabad, Telangana 500034',
    phone: '+914000000100',
    emergencyPhone: '+914000000108',
  },
  {
    branchId: BRANCH.bengaluru,
    name: 'Wellness Hospital, Whitefield',
    city: 'Bengaluru',
    address: 'ITPL Main Road, Whitefield, Bengaluru, Karnataka 560066',
    phone: '+918000000100',
    emergencyPhone: '+918000000108',
  },
  {
    branchId: BRANCH.chennai,
    name: 'Wellness Hospital, Adyar',
    city: 'Chennai',
    address: 'LB Road, Adyar, Chennai, Tamil Nadu 600020',
    phone: '+914400000100',
    emergencyPhone: '+914400000108',
  },
];

/** Each branch's GST number, printed on its tax invoices. */
export const BRANCH_GSTIN: Record<string, string> = {
  [BRANCH.hyderabad]: '36AAACW1234F1Z5',
  [BRANCH.bengaluru]: '29AAACW1234F1Z1',
  [BRANCH.chennai]: '33AAACW1234F1Z8',
};

const BRANCH_LANGUAGES: Record<string, string[]> = {
  [BRANCH.hyderabad]: ['English', 'Hindi', 'Telugu'],
  [BRANCH.bengaluru]: ['English', 'Hindi', 'Kannada'],
  [BRANCH.chennai]: ['English', 'Tamil'],
};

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
  specialty: string,
  /** The first branch is the doctor's main branch. */
  branchIds: string[],
  feeRupees: number,
  offersVideo: boolean,
];

const { hyderabad: HYD, bengaluru: BLR, chennai: CHN } = BRANCH;

// 10 specialties, one doctor per branch each: 30 doctors.
const DOCTOR_ROWS: DoctorRow[] = [
  ['DR-001', 'Dr. Ananya Rao', 'General Medicine', [HYD, BLR], 600, true],
  ['DR-002', 'Dr. Vikram Shetty', 'General Medicine', [BLR], 600, true],
  ['DR-003', 'Dr. Meena Krishnan', 'General Medicine', [CHN], 500, true],
  ['DR-004', 'Dr. Arjun Reddy', 'Cardiology', [HYD], 1200, true],
  ['DR-005', 'Dr. Kavitha Nair', 'Cardiology', [BLR, CHN], 1200, false],
  ['DR-006', 'Dr. Suresh Iyer', 'Cardiology', [CHN], 1100, true],
  ['DR-007', 'Dr. Priya Sharma', 'Paediatrics', [HYD], 700, true],
  ['DR-008', 'Dr. Rahul Hegde', 'Paediatrics', [BLR], 700, true],
  ['DR-009', 'Dr. Lakshmi Subramanian', 'Paediatrics', [CHN], 650, false],
  ['DR-010', 'Dr. Sneha Kulkarni', 'Obstetrics and Gynaecology', [HYD, BLR], 900, true],
  ['DR-011', 'Dr. Deepa Gowda', 'Obstetrics and Gynaecology', [BLR], 900, false],
  ['DR-012', 'Dr. Revathi Raman', 'Obstetrics and Gynaecology', [CHN], 850, true],
  ['DR-013', 'Dr. Karthik Varma', 'Orthopaedics', [HYD], 1000, false],
  ['DR-014', 'Dr. Manoj Patil', 'Orthopaedics', [BLR], 1000, false],
  ['DR-015', 'Dr. Senthil Kumar', 'Orthopaedics', [CHN], 950, false],
  ['DR-016', 'Dr. Nisha Agarwal', 'Dermatology', [HYD], 800, true],
  ['DR-017', 'Dr. Pooja Menon', 'Dermatology', [BLR], 800, true],
  ['DR-018', 'Dr. Divya Chandran', 'Dermatology', [CHN], 750, true],
  ['DR-019', 'Dr. Ravi Teja', 'ENT', [HYD], 700, false],
  ['DR-020', 'Dr. Shalini Bhat', 'ENT', [BLR], 700, false],
  ['DR-021', 'Dr. Ganesh Murthy', 'ENT', [CHN, BLR], 650, false],
  ['DR-022', 'Dr. Farah Siddiqui', 'Endocrinology', [HYD], 1100, true],
  ['DR-023', 'Dr. Naveen Prasad', 'Endocrinology', [BLR], 1100, true],
  ['DR-024', 'Dr. Aishwarya Venkatesh', 'Endocrinology', [CHN], 1000, true],
  ['DR-025', 'Dr. Sanjay Gupta', 'Neurology', [HYD, CHN], 1300, true],
  ['DR-026', 'Dr. Rohini Joshi', 'Neurology', [BLR], 1300, false],
  ['DR-027', 'Dr. Prakash Pillai', 'Neurology', [CHN], 1200, false],
  ['DR-028', 'Dr. Imran Khan', 'Pulmonology', [HYD], 900, true],
  ['DR-029', 'Dr. Harish Rao', 'Pulmonology', [BLR], 900, true],
  ['DR-030', 'Dr. Uma Sundaram', 'Pulmonology', [CHN], 850, false],
];

/** A video consultation costs 80% of the in-person fee at the doctor's main branch. */
const VIDEO_FEE_SHARE = 0.8;

export const DOCTORS: Doctor[] = DOCTOR_ROWS.map(
  ([doctorId, name, specialty, branchIds, feeRupees, offersVideo]) => {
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
      specialty,
      qualifications: QUALIFICATIONS[specialty] ?? ['MBBS'],
      languages: BRANCH_LANGUAGES[mainBranch] ?? ['English'],
      branchIds,
      fees: [...inPersonFees, ...videoFees],
    };
  },
);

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
