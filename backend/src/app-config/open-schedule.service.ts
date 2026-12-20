import { Injectable } from '@nestjs/common';
import {
  SchedulingPort,
  type Branch,
  type Doctor,
  type NextSlotQuery,
  type Slot,
  type SlotQuery,
} from '../integrations/ports/scheduling.port.js';
import { AppConfigService } from './app-config.service.js';

/**
 * The branches, doctors and times that patients can choose from now: only those of the pilot
 * branches, and no video consultations while they are turned off. Appointments that exist already
 * are read from the `SchedulingPort` itself, so that they stay complete.
 */
@Injectable()
export class OpenScheduleService {
  constructor(
    private readonly scheduling: SchedulingPort,
    private readonly config: AppConfigService,
  ) {}

  async listBranches(): Promise<Branch[]> {
    const branches = await this.scheduling.listBranches();
    return branches.filter(({ branchId }) => this.config.isOpenBranch(branchId));
  }

  async listDoctors(): Promise<Doctor[]> {
    return (await this.scheduling.listDoctors()).flatMap((doctor) => this.openDoctor(doctor) ?? []);
  }

  async getDoctor(doctorId: string): Promise<Doctor | null> {
    const doctor = await this.scheduling.getDoctor(doctorId);
    return doctor && this.openDoctor(doctor);
  }

  async listSlots(query: SlotQuery): Promise<Slot[]> {
    return (await this.scheduling.listSlots(query)).filter((slot) => this.isOpen(slot));
  }

  async listNextSlots({ doctors, ...window }: NextSlotQuery): Promise<Slot[]> {
    const open = doctors
      .map(({ doctorId, places }) => ({
        doctorId,
        places: places.filter((place) => this.isOpen(place)),
      }))
      .filter(({ places }) => places.length > 0);
    return open.length > 0 ? this.scheduling.listNextSlots({ doctors: open, ...window }) : [];
  }

  /** Null when nothing is left to book with this doctor. */
  private openDoctor(doctor: Doctor): Doctor | null {
    const fees = doctor.fees.filter((fee) => this.isOpen(fee));
    const isLeft = (branchId: string) => {
      const isHere = (fee: { branchId: string }) => fee.branchId === branchId;
      return this.config.isOpenBranch(branchId) && (fees.some(isHere) || !doctor.fees.some(isHere));
    };
    const branchIds = doctor.branchIds.filter(isLeft);
    return branchIds.length > 0 ? { ...doctor, branchIds, fees } : null;
  }

  private isOpen({ branchId, mode }: Pick<Slot, 'branchId' | 'mode'>): boolean {
    return (
      this.config.isOpenBranch(branchId) && (mode !== 'video' || this.config.isOn('telehealth'))
    );
  }
}
