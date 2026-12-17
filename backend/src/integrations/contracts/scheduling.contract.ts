import { beforeEach, describe, expect, it } from 'vitest';
import type { SchedulingPort, Slot } from '../ports/scheduling.port.js';
import { expectIsoDateTime, expectPortError, type Setup } from './helpers.js';

export interface SchedulingContractSetup {
  adapter: SchedulingPort;
  patientId: string;
  /** A doctor with at least two free slots between `from` and `to`. */
  doctorId: string;
  specialty: string;
  from: string;
  to: string;
}

export function describeSchedulingContract(
  label: string,
  setup: Setup<SchedulingContractSetup>,
): void {
  describe(`SchedulingPort contract: ${label}`, () => {
    let ctx: SchedulingContractSetup;
    let slots: Slot[];

    beforeEach(async () => {
      ctx = await setup();
      slots = await freeSlots();
    });

    function freeSlots(): Promise<Slot[]> {
      return ctx.adapter.listSlots({ doctorId: ctx.doctorId, from: ctx.from, to: ctx.to });
    }

    function freeSlot(index: number): Slot {
      const slot = slots[index];
      if (!slot) throw new Error(`The contract needs at least ${index + 1} free slots`);
      return slot;
    }

    async function book(slot: Slot) {
      const hold = await ctx.adapter.holdSlot(slot.slotId, ctx.patientId);
      return ctx.adapter.confirmHold(hold.holdId);
    }

    it('lists branches with an emergency number', async () => {
      const branches = await ctx.adapter.listBranches();

      expect(branches.length).toBeGreaterThan(0);
      for (const branch of branches) {
        expect(branch.branchId).toBeTruthy();
        expect(branch.emergencyPhone).toMatch(/^\+\d+$/);
      }
    });

    it('filters doctors by specialty', async () => {
      const doctors = await ctx.adapter.searchDoctors({ specialty: ctx.specialty });

      expect(doctors.map((doctor) => doctor.doctorId)).toContain(ctx.doctorId);
      expect(doctors.every((doctor) => doctor.specialty === ctx.specialty)).toBe(true);
    });

    it('returns a doctor by ID, and null for an unknown ID', async () => {
      await expect(ctx.adapter.getDoctor(ctx.doctorId)).resolves.toMatchObject({
        doctorId: ctx.doctorId,
      });
      await expect(ctx.adapter.getDoctor('DR-DOES-NOT-EXIST')).resolves.toBeNull();
    });

    it("lists the doctor's free slots inside the window, in time order", () => {
      expect(slots.length).toBeGreaterThan(1);
      const from = Date.parse(ctx.from);
      const to = Date.parse(ctx.to);
      slots.forEach((slot, index) => {
        expectIsoDateTime(slot.startsAt);
        expect(slot.doctorId).toBe(ctx.doctorId);
        expect(Date.parse(slot.startsAt)).toBeGreaterThanOrEqual(from);
        expect(Date.parse(slot.startsAt)).toBeLessThan(to);
        expect(Date.parse(slot.endsAt)).toBeGreaterThan(Date.parse(slot.startsAt));
        const previous = slots[index - 1];
        if (previous) {
          expect(Date.parse(slot.startsAt)).toBeGreaterThanOrEqual(Date.parse(previous.startsAt));
        }
      });
    });

    it('holds a slot, refuses a second hold, and frees it again on release', async () => {
      const slot = freeSlot(0);
      const hold = await ctx.adapter.holdSlot(slot.slotId, ctx.patientId);

      expect(hold).toMatchObject({ slotId: slot.slotId, patientId: ctx.patientId });
      expect(Date.parse(hold.expiresAt)).toBeGreaterThan(Date.now());
      await expectPortError(ctx.adapter.holdSlot(slot.slotId, 'MRN-SOMEONE-ELSE'), 'CONFLICT');

      await ctx.adapter.releaseHold(hold.holdId);
      const again = await ctx.adapter.holdSlot(slot.slotId, ctx.patientId);
      expect(again.slotId).toBe(slot.slotId);
    });

    it('refuses to hold an unknown slot', async () => {
      await expectPortError(ctx.adapter.holdSlot('SL-DOES-NOT-EXIST', ctx.patientId), 'NOT_FOUND');
    });

    it('books a held slot, which then no longer shows as free', async () => {
      const slot = freeSlot(0);
      const appointment = await book(slot);

      expect(appointment).toMatchObject({
        patientId: ctx.patientId,
        doctorId: ctx.doctorId,
        startsAt: slot.startsAt,
        status: 'booked',
      });
      expect((await freeSlots()).map((free) => free.slotId)).not.toContain(slot.slotId);
      await expect(ctx.adapter.getAppointment(appointment.appointmentId)).resolves.toEqual(
        appointment,
      );
      const mine = await ctx.adapter.listAppointments(ctx.patientId);
      expect(mine.map((item) => item.appointmentId)).toContain(appointment.appointmentId);
    });

    it('refuses to confirm a hold that was released', async () => {
      const hold = await ctx.adapter.holdSlot(freeSlot(0).slotId, ctx.patientId);
      await ctx.adapter.releaseHold(hold.holdId);

      await expectPortError(ctx.adapter.confirmHold(hold.holdId), 'CONFLICT');
    });

    it('reschedules an appointment to another free slot', async () => {
      const booked = await book(freeSlot(0));
      const target = freeSlot(1);

      const moved = await ctx.adapter.rescheduleAppointment(booked.appointmentId, target.slotId);

      expect(moved).toMatchObject({
        appointmentId: booked.appointmentId,
        startsAt: target.startsAt,
        status: 'booked',
      });
    });

    it('cancels an appointment and frees its slot', async () => {
      const slot = freeSlot(0);
      const booked = await book(slot);

      const cancelled = await ctx.adapter.cancelAppointment(
        booked.appointmentId,
        'Patient request',
      );

      expect(cancelled.status).toBe('cancelled');
      expect((await freeSlots()).map((item) => item.slotId)).toContain(slot.slotId);
    });

    it('reports NOT_FOUND when changing an unknown appointment', async () => {
      await expectPortError(
        ctx.adapter.cancelAppointment('AP-DOES-NOT-EXIST', 'Patient request'),
        'NOT_FOUND',
      );
    });
  });
}
