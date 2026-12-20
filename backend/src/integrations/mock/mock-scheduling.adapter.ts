import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError } from '../ports/common.js';
import {
  SchedulingPort,
  type Branch,
  type Doctor,
  type HisAppointment,
  type HospitalChangeReason,
  type NextSlotQuery,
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
  /** The booking that each confirmed hold became. */
  protected readonly confirmed = new Map<string, string>();
  protected readonly appointments: Map<string, HisAppointment>;
  /** The last link to the video consultation that each appointment got. */
  protected readonly doctorLinks = new Map<string, string>();
  /** When each appointment was booked or last changed. */
  protected readonly changedAt = new Map<string, number>();

  constructor() {
    const now = new Date();
    this.slots = mapById(buildSlots(now), 'slotId');
    this.appointments = mapById(buildAppointments(now), 'appointmentId');
    for (const id of this.appointments.keys()) this.changedAt.set(id, now.getTime());
  }

  async listBranches(): Promise<Branch[]> {
    return [...this.branches.values()];
  }

  async listDoctors(): Promise<Doctor[]> {
    return [...this.doctors.values()];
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

  async listNextSlots({ doctors, from, to }: NextSlotQuery): Promise<Slot[]> {
    const next = await Promise.all(
      doctors.map(async ({ doctorId, places }) => {
        const slots = await this.listSlots({ doctorId, from, to });
        return slots.find((slot) =>
          places.some((place) => place.branchId === slot.branchId && place.mode === slot.mode),
        );
      }),
    );
    return next.filter((slot) => slot !== undefined);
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
    const booked = this.confirmed.get(holdId);
    if (booked) return this.requireAppointment(booked);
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
    this.save(appointment);
    this.confirmed.set(holdId, appointment.appointmentId);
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
    this.save(moved);
    return moved;
  }

  async cancelAppointment(appointmentId: string, _reason: string): Promise<HisAppointment> {
    const cancelled: HisAppointment = {
      ...this.requireAppointment(appointmentId),
      status: 'cancelled',
    };
    this.save(cancelled);
    return cancelled;
  }

  async markNoShow(appointmentId: string): Promise<HisAppointment> {
    const appointment = this.requireAppointment(appointmentId);
    if (appointment.status !== 'booked' && appointment.status !== 'no-show') {
      throw new PortError('CONFLICT', `Appointment ${appointmentId} is ${appointment.status}`);
    }
    const missed: HisAppointment = { ...appointment, status: 'no-show' };
    this.save(missed);
    return missed;
  }

  async completeAppointment(appointmentId: string): Promise<HisAppointment> {
    const appointment = this.requireAppointment(appointmentId);
    if (appointment.status === 'cancelled' || appointment.status === 'no-show') {
      throw new PortError('CONFLICT', `Appointment ${appointmentId} is ${appointment.status}`);
    }
    return this.save({ ...appointment, status: 'completed' });
  }

  async saveDoctorLink(appointmentId: string, url: string): Promise<void> {
    this.requireAppointment(appointmentId);
    this.doctorLinks.set(appointmentId, url);
    // Written straight to the terminal, to try the doctor's side of a made-up appointment.
    if (process.env.DOCTOR_LINK_MOCK_PRINT === 'true') {
      process.stdout.write(`[mock hospital] Doctor's link for ${appointmentId}: ${url}\n`);
    }
  }

  async getAppointment(appointmentId: string): Promise<HisAppointment | null> {
    return this.appointments.get(appointmentId) ?? null;
  }

  async listChangedAppointments(since: string): Promise<HisAppointment[]> {
    return [...this.appointments.values()].filter(
      ({ appointmentId }) => (this.changedAt.get(appointmentId) ?? 0) >= Date.parse(since),
    );
  }

  /** For tests and demos: the hospital cancels an appointment. */
  simulateHospitalCancel(
    appointmentId: string,
    reason: HospitalChangeReason = 'doctor-unavailable',
  ): HisAppointment {
    return this.save({
      ...this.requireAppointment(appointmentId),
      status: 'cancelled',
      hospitalChange: { kind: 'cancelled', reason, changedAt: new Date().toISOString() },
    });
  }

  /** For tests and demos: the hospital moves an appointment to another time. */
  simulateHospitalMove(
    appointmentId: string,
    { startsAt, endsAt }: Pick<Slot, 'startsAt' | 'endsAt'>,
    reason: HospitalChangeReason = 'doctor-unavailable',
  ): HisAppointment {
    return this.save({
      ...this.requireAppointment(appointmentId),
      startsAt,
      endsAt,
      hospitalChange: { kind: 'moved', reason, changedAt: new Date().toISOString() },
    });
  }

  async listAppointments(patientId: string): Promise<HisAppointment[]> {
    return [...this.appointments.values()].filter(
      (appointment) => appointment.patientId === patientId,
    );
  }

  private save(appointment: HisAppointment): HisAppointment {
    this.appointments.set(appointment.appointmentId, appointment);
    this.changedAt.set(appointment.appointmentId, Date.now());
    return appointment;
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
