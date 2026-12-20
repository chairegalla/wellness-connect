import { Injectable } from '@nestjs/common';
import { OpenScheduleService } from '../app-config/open-schedule.service.js';
import { slotWindow } from '../doctors/slot-window.js';
import type { Doctor, Slot } from '../integrations/ports/scheduling.port.js';
import { ChangeService } from './change.service.js';

const MAX_SLOTS = 5;
const MAX_DOCTORS = 3;

export interface Alternatives {
  sameDoctor: Slot[];
  otherDoctors: { doctor: Pick<Doctor, 'doctorId' | 'name' | 'specialty'>; nextSlot: Slot }[];
}

/** Other times for an appointment that the hospital cancelled, or that the patient missed. */
@Injectable()
export class AlternativeService {
  constructor(
    private readonly schedule: OpenScheduleService,
    private readonly changes: ChangeService,
  ) {}

  /** The same type of consultation, with the branch of the appointment first. */
  async find(profileId: string, appointmentId: string): Promise<Alternatives> {
    const { doctorId, branchId, mode } = await this.changes.ownAppointment(
      profileId,
      appointmentId,
    );
    const window = slotWindow();
    const [slots, doctors] = await Promise.all([
      this.schedule.listSlots({ doctorId, mode, ...window }),
      this.schedule.listDoctors(),
    ]);
    const specialty = doctors.find((doctor) => doctor.doctorId === doctorId)?.specialty;
    const others = doctors
      .filter((doctor) => doctor.doctorId !== doctorId && doctor.specialty === specialty)
      .map((doctor) => ({
        doctorId: doctor.doctorId,
        places: doctor.fees
          .filter((fee) => fee.mode === mode)
          .map((fee) => ({ branchId: fee.branchId, mode })),
      }))
      .filter(({ places }) => places.length > 0);
    const next =
      others.length > 0 ? await this.schedule.listNextSlots({ doctors: others, ...window }) : [];

    const isElsewhere = (slot: Slot) => Number(slot.branchId !== branchId);
    const nearestFirst = (a: Slot, b: Slot) =>
      isElsewhere(a) - isElsewhere(b) || Date.parse(a.startsAt) - Date.parse(b.startsAt);
    return {
      sameDoctor: slots.sort(nearestFirst).slice(0, MAX_SLOTS),
      otherDoctors: next
        .sort(nearestFirst)
        .slice(0, MAX_DOCTORS)
        .map((nextSlot) => {
          const other = doctors.find((doctor) => doctor.doctorId === nextSlot.doctorId)!;
          const { name } = other;
          return {
            doctor: { doctorId: other.doctorId, name, specialty: other.specialty },
            nextSlot,
          };
        }),
    };
  }
}
