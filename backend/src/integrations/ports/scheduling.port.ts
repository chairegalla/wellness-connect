import type { IsoDateTime, Paise } from './common.js';

export type ConsultationMode = 'in-person' | 'video';

export interface Branch {
  branchId: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  emergencyPhone: string;
  /** Null when the hospital has not given the exact place; the address is used instead. */
  mapLocation: { latitude: number; longitude: number } | null;
  departments: string[];
}

export interface DoctorFee {
  branchId: string;
  mode: ConsultationMode;
  amountPaise: Paise;
}

export interface Doctor {
  doctorId: string;
  name: string;
  /** An https address. Null when the hospital has no photo. */
  photoUrl: string | null;
  gender: 'female' | 'male' | 'other';
  specialty: string;
  qualifications: string[];
  /** Null when the hospital has not recorded it. */
  experienceYears: number | null;
  languages: string[];
  branchIds: string[];
  /** One for each branch and consultation type the doctor offers. */
  fees: DoctorFee[];
}

/** The doctors to find the next slot for, each with the places that count. */
export interface NextSlotQuery {
  doctors: { doctorId: string; places: { branchId: string; mode: ConsultationMode }[] }[];
  from: IsoDateTime;
  to: IsoDateTime;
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

/** Coded, because free text from the hospital could hold health information. */
export type HospitalChangeReason = 'doctor-unavailable' | 'branch-closed' | 'other';

export interface HospitalChange {
  kind: 'cancelled' | 'moved';
  reason: HospitalChangeReason;
  changedAt: IsoDateTime;
}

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
  /** The last time the hospital itself cancelled or moved it, not the patient. */
  hospitalChange?: HospitalChange;
}

/** Branches, doctors, slots and appointments, all owned by the HIS. */
export abstract class SchedulingPort {
  abstract listBranches(): Promise<Branch[]>;

  /** Every doctor who sees patients. The backend does the searching and filtering itself. */
  abstract listDoctors(): Promise<Doctor[]>;

  abstract getDoctor(doctorId: string): Promise<Doctor | null>;

  abstract listSlots(query: SlotQuery): Promise<Slot[]>;

  /** The earliest free slot of each doctor. Doctors without one are left out. */
  abstract listNextSlots(query: NextSlotQuery): Promise<Slot[]>;

  /** Throws `CONFLICT` if the slot is already held or booked. */
  abstract holdSlot(slotId: string, patientId: string): Promise<SlotHold>;

  /** Frees the slot. Does nothing if the hold is gone or has become a booking. */
  abstract releaseHold(holdId: string): Promise<void>;

  /**
   * Turns a hold into a booking. Throws `CONFLICT` if the hold has expired. Confirming it again
   * returns the same booking, so that a lost answer can be asked for again.
   */
  abstract confirmHold(holdId: string): Promise<HisAppointment>;

  /**
   * Moves it to another slot. The slot may be of the other type, when a patient wants to come in
   * person instead of a video consultation.
   */
  abstract rescheduleAppointment(appointmentId: string, newSlotId: string): Promise<HisAppointment>;

  abstract cancelAppointment(appointmentId: string, reason: string): Promise<HisAppointment>;

  /** Records that the patient did not attend. Doing it again changes nothing. */
  abstract markNoShow(appointmentId: string): Promise<HisAppointment>;

  /**
   * Records that a video consultation has taken place. Doing it again changes nothing. Throws
   * `CONFLICT` when it was cancelled or the patient did not attend.
   */
  abstract completeAppointment(appointmentId: string): Promise<HisAppointment>;

  /**
   * Shows the doctor of a video consultation the link that opens it, in place of an earlier one.
   * Whoever has it can act as the doctor, so nobody else may see it.
   */
  abstract saveDoctorLink(appointmentId: string, url: string): Promise<void>;

  abstract getAppointment(appointmentId: string): Promise<HisAppointment | null>;

  /** The appointments of all patients that were booked or changed in any way since then. */
  abstract listChangedAppointments(since: IsoDateTime): Promise<HisAppointment[]>;

  abstract listAppointments(patientId: string): Promise<HisAppointment[]>;
}
