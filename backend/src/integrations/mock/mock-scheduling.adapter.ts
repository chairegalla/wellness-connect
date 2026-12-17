import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError } from '../ports/common.js';
import {
  SchedulingPort,
  type Branch,
  type Doctor,
  type DoctorSearch,
  type HisAppointment,
  type Slot,
  type SlotHold,
  type SlotQuery,
} from '../ports/scheduling.port.js';
import { BRANCHES, DOCTORS, buildAppointments, buildSlots, mapById } from './fixtures/index.js';

/** How long a held slot stays reserved before the job queue releases it (see design.md). */
const HOLD_MINUTES = 10;

@Injectable()
export class MockSchedulingAdapter implements SchedulingPort {
  protected readonly branches: Map<string, Branch> = mapById(BRANCHES, 'branchId');
  protected readonly doctors: Map<string, Doctor> = mapById(DOCTORS, 'doctorId');
  protected readonly slots: Map<string, Slot>;
  protected readonly holds = new Map<string, SlotHold>();
  protected readonly appointments: Map<string, HisAppointment>;

  constructor() {
    const now = new Date();
    this.slots = mapById(buildSlots(now), 'slotId');
    this.appointments = mapById(buildAppointments(now), 'appointmentId');
  }

  async listBranches(): Promise<Branch[]> {
    return [...this.branches.values()];
  }

  async searchDoctors(search: DoctorSearch): Promise<Doctor[]> {
    const text = search.text?.toLowerCase();
    return [...this.doctors.values()].filter(
      (doctor) =>
        (!text ||
          doctor.name.toLowerCase().includes(text) ||
          doctor.specialty.toLowerCase().includes(text)) &&
        (!search.specialty || doctor.specialty === search.specialty) &&
        (!search.branchId || doctor.branchIds.includes(search.branchId)) &&
        (!search.language || doctor.languages.includes(search.language)) &&
        (!search.mode || doctor.fees.some((fee) => fee.mode === search.mode)),
    );
  }

  async getDoctor(doctorId: string): Promise<Doctor | null> {
    return this.doctors.get(doctorId) ?? null;
  }

  async listSlots(query: SlotQuery): Promise<Slot[]> {
    const from = Date.parse(query.from);
    const to = Date.parse(query.to);
    return [...this.slots.values()]
      .filter(
        (slot) =>
          slot.doctorId === query.doctorId &&
          (!query.branchId || slot.branchId === query.branchId) &&
          (!query.mode || slot.mode === query.mode) &&
          Date.parse(slot.startsAt) >= from &&
          Date.parse(slot.startsAt) < to &&
          !this.isTaken(slot.slotId),
      )
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  }

  async holdSlot(slotId: string, patientId: string): Promise<SlotHold> {
    if (!this.slots.has(slotId)) throw new PortError('NOT_FOUND', `Slot ${slotId} not found`);
    if (this.isTaken(slotId)) throw new PortError('CONFLICT', `Slot ${slotId} is already taken`);
    const hold: SlotHold = {
      holdId: randomUUID(),
      slotId,
      patientId,
      expiresAt: new Date(Date.now() + HOLD_MINUTES * 60_000).toISOString(),
    };
    this.holds.set(hold.holdId, hold);
    return hold;
  }

  async releaseHold(holdId: string): Promise<void> {
    this.holds.delete(holdId);
  }

  async confirmHold(holdId: string): Promise<HisAppointment> {
    const hold = this.holds.get(holdId);
    if (!hold || Date.parse(hold.expiresAt) <= Date.now()) {
      this.holds.delete(holdId);
      throw new PortError('CONFLICT', `Hold ${holdId} has expired`);
    }
    const slot = this.requireSlot(hold.slotId);
    this.holds.delete(holdId);
    const appointment: HisAppointment = {
      appointmentId: randomUUID(),
      patientId: hold.patientId,
      doctorId: slot.doctorId,
      branchId: slot.branchId,
      mode: slot.mode,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      status: 'booked',
    };
    this.appointments.set(appointment.appointmentId, appointment);
    return appointment;
  }

  async rescheduleAppointment(appointmentId: string, newSlotId: string): Promise<HisAppointment> {
    const appointment = this.requireAppointment(appointmentId);
    const slot = this.requireSlot(newSlotId);
    if (this.isTaken(newSlotId))
      throw new PortError('CONFLICT', `Slot ${newSlotId} is already taken`);
    const moved: HisAppointment = {
      ...appointment,
      branchId: slot.branchId,
      mode: slot.mode,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
    };
    this.appointments.set(appointmentId, moved);
    return moved;
  }

  async cancelAppointment(appointmentId: string, _reason: string): Promise<HisAppointment> {
    const cancelled: HisAppointment = {
      ...this.requireAppointment(appointmentId),
      status: 'cancelled',
    };
    this.appointments.set(appointmentId, cancelled);
    return cancelled;
  }

  async getAppointment(appointmentId: string): Promise<HisAppointment | null> {
    return this.appointments.get(appointmentId) ?? null;
  }

  async listAppointments(patientId: string): Promise<HisAppointment[]> {
    return [...this.appointments.values()].filter(
      (appointment) => appointment.patientId === patientId,
    );
  }

  private isTaken(slotId: string): boolean {
    const slot = this.slots.get(slotId);
    const now = Date.now();
    const held = [...this.holds.values()].some(
      (hold) => hold.slotId === slotId && Date.parse(hold.expiresAt) > now,
    );
    const booked = [...this.appointments.values()].some(
      (appointment) =>
        appointment.status !== 'cancelled' &&
        appointment.doctorId === slot?.doctorId &&
        appointment.startsAt === slot?.startsAt,
    );
    return held || booked;
  }

  private requireSlot(slotId: string): Slot {
    const slot = this.slots.get(slotId);
    if (!slot) throw new PortError('NOT_FOUND', `Slot ${slotId} not found`);
    return slot;
  }

  private requireAppointment(appointmentId: string): HisAppointment {
    const appointment = this.appointments.get(appointmentId);
    if (!appointment) throw new PortError('NOT_FOUND', `Appointment ${appointmentId} not found`);
    return appointment;
  }
}
