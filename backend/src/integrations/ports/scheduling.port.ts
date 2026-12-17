import type { IsoDateTime, Paise } from './common.js';

export type ConsultationMode = 'in-person' | 'video';

export interface Branch {
  branchId: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  emergencyPhone: string;
}

export interface DoctorFee {
  branchId: string;
  mode: ConsultationMode;
  amountPaise: Paise;
}

export interface Doctor {
  doctorId: string;
  name: string;
  specialty: string;
  qualifications: string[];
  languages: string[];
  branchIds: string[];
  fees: DoctorFee[];
}

export interface DoctorSearch {
  text?: string;
  specialty?: string;
  branchId?: string;
  language?: string;
  mode?: ConsultationMode;
}

export interface SlotQuery {
  doctorId: string;
  branchId?: string;
  mode?: ConsultationMode;
  from: IsoDateTime;
  to: IsoDateTime;
}

export interface Slot {
  slotId: string;
  doctorId: string;
  branchId: string;
  mode: ConsultationMode;
  startsAt: IsoDateTime;
  endsAt: IsoDateTime;
}

/** A slot reserved in the HIS for a short time while the patient pays or confirms. */
export interface SlotHold {
  holdId: string;
  slotId: string;
  patientId: string;
  expiresAt: IsoDateTime;
}

export type HisAppointmentStatus =
  'booked' | 'checked-in' | 'in-consultation' | 'completed' | 'cancelled' | 'no-show';

export interface HisAppointment {
  appointmentId: string;
  patientId: string;
  doctorId: string;
  branchId: string;
  mode: ConsultationMode;
  startsAt: IsoDateTime;
  endsAt: IsoDateTime;
  status: HisAppointmentStatus;
  /** The patient's place in the queue once checked in. */
  queueNumber?: number;
  /** Set when the hospital cancelled or moved the appointment. */
  hospitalChangeReason?: string;
}

/** Branches, doctors, slots and appointments, all owned by the HIS. */
export abstract class SchedulingPort {
  abstract listBranches(): Promise<Branch[]>;

  abstract searchDoctors(search: DoctorSearch): Promise<Doctor[]>;

  abstract getDoctor(doctorId: string): Promise<Doctor | null>;

  abstract listSlots(query: SlotQuery): Promise<Slot[]>;

  /** Throws `CONFLICT` if the slot is already held or booked. */
  abstract holdSlot(slotId: string, patientId: string): Promise<SlotHold>;

  abstract releaseHold(holdId: string): Promise<void>;

  /** Turns a hold into a booking. Throws `CONFLICT` if the hold has expired. */
  abstract confirmHold(holdId: string): Promise<HisAppointment>;

  abstract rescheduleAppointment(appointmentId: string, newSlotId: string): Promise<HisAppointment>;

  abstract cancelAppointment(appointmentId: string, reason: string): Promise<HisAppointment>;

  abstract getAppointment(appointmentId: string): Promise<HisAppointment | null>;

  abstract listAppointments(patientId: string): Promise<HisAppointment[]>;
}
