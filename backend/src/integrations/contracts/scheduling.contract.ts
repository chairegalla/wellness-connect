import { beforeEach, describe, expect, it } from 'vitest';
import type { SchedulingPort, Slot } from '../ports/scheduling.port.js';
import { expectIsoDateTime, expectPortError, type Setup } from './helpers.js';

export interface SchedulingContractSetup {
  adapter: SchedulingPort;
  patientId: string;
  /** A doctor with at least two free slots between `from` and `to`. */
  doctorId: string;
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

    it('lists branches with an emergency number, departments and a valid map location', async () => {
      const branches = await ctx.adapter.listBranches();

      expect(branches.length).toBeGreaterThan(0);
      for (const branch of branches) {
        expect(branch.branchId).toBeTruthy();
        expect(branch.emergencyPhone).toMatch(/^\+\d+$/);
        expect(branch.departments.length).toBeGreaterThan(0);
        if (branch.mapLocation) {
          // All branches are in India. This also catches a swapped latitude and longitude.
          expect(branch.mapLocation.latitude).toBeGreaterThan(6);
          expect(branch.mapLocation.latitude).toBeLessThan(38);
          expect(branch.mapLocation.longitude).toBeGreaterThan(68);
          expect(branch.mapLocation.longitude).toBeLessThan(98);
        }
      }
    });

    it('lists the doctors, each with a fee at every branch where they work', async () => {
      const doctors = await ctx.adapter.listDoctors();

      expect(doctors.map((doctor) => doctor.doctorId)).toContain(ctx.doctorId);
      for (const doctor of doctors) {
        expect(doctor.specialty).toBeTruthy();
        expect(new Set(doctor.fees.map((fee) => fee.branchId))).toEqual(new Set(doctor.branchIds));
        if (doctor.photoUrl) expect(doctor.photoUrl).toMatch(/^https:\/\//);
      }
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

    it('finds the next slot at the given places, and leaves out a doctor without one', async () => {
      const { doctorId, from, to } = ctx;
      const { branchId, mode } = freeSlot(0);
      const next = (places: { branchId: string; mode: typeof mode }[]) =>
        ctx.adapter.listNextSlots({ doctors: [{ doctorId, places }], from, to });

      await expect(next([{ branchId, mode }])).resolves.toEqual([freeSlot(0)]);
      await expect(next([{ branchId: 'BR-DOES-NOT-EXIST', mode }])).resolves.toEqual([]);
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

    it('gives the same booking when a hold is confirmed again, and keeps it on release', async () => {
      const hold = await ctx.adapter.holdSlot(freeSlot(0).slotId, ctx.patientId);
      const booked = await ctx.adapter.confirmHold(hold.holdId);

      await expect(ctx.adapter.confirmHold(hold.holdId)).resolves.toEqual(booked);
      await ctx.adapter.releaseHold(hold.holdId);
      await expect(ctx.adapter.getAppointment(booked.appointmentId)).resolves.toEqual(booked);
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

    it('lists what was booked or changed since a time, whoever the patient is', async () => {
      const changedSince = async (time: number) =>
        (await ctx.adapter.listChangedAppointments(new Date(time).toISOString())).map(
          ({ appointmentId, status }) => [appointmentId, status],
        );
      const before = Date.now() - 1_000;
      const { appointmentId } = await book(freeSlot(0));
      await expect(changedSince(before)).resolves.toContainEqual([appointmentId, 'booked']);

      await ctx.adapter.cancelAppointment(appointmentId, 'Patient request');

      await expect(changedSince(before)).resolves.toContainEqual([appointmentId, 'cancelled']);
      await expect(changedSince(Date.now() + 60_000)).resolves.toEqual([]);
    });

    it('marks a booked appointment as no-show, also twice, but not a cancelled one', async () => {
      const { appointmentId } = await book(freeSlot(0));

      for (let run = 0; run < 2; run++) {
        const missed = await ctx.adapter.markNoShow(appointmentId);
        expect(missed).toMatchObject({ appointmentId, status: 'no-show' });
      }

      const cancelled = await book(freeSlot(1));
      await ctx.adapter.cancelAppointment(cancelled.appointmentId, 'Patient request');
      await expectPortError(ctx.adapter.markNoShow(cancelled.appointmentId), 'CONFLICT');
    });

    it('completes an appointment, also twice, but not a cancelled one', async () => {
      const { appointmentId } = await book(freeSlot(0));

      for (let run = 0; run < 2; run++) {
        const done = await ctx.adapter.completeAppointment(appointmentId);
        expect(done).toMatchObject({ appointmentId, status: 'completed' });
      }

      const cancelled = await book(freeSlot(1));
      await ctx.adapter.cancelAppointment(cancelled.appointmentId, 'Patient request');
      await expectPortError(ctx.adapter.completeAppointment(cancelled.appointmentId), 'CONFLICT');
    });

    it("takes the doctor's link to a video consultation, and a newer one", async () => {
      const { appointmentId } = await book(freeSlot(0));
      for (const key of ['first', 'second']) {
        const link = `https://doctor.example/visit#${key}`;
        await expect(ctx.adapter.saveDoctorLink(appointmentId, link)).resolves.toBeUndefined();
      }
      await expectPortError(
        ctx.adapter.saveDoctorLink('AP-DOES-NOT-EXIST', 'https://doctor.example/visit#x'),
        'NOT_FOUND',
      );
    });

    it('reports NOT_FOUND when changing an unknown appointment', async () => {
      await expectPortError(
        ctx.adapter.cancelAppointment('AP-DOES-NOT-EXIST', 'Patient request'),
        'NOT_FOUND',
      );
    });
  });
}
