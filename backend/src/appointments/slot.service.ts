import { HttpStatus, Injectable, type HttpException } from '@nestjs/common';
import { OpenScheduleService } from '../app-config/open-schedule.service.js';
import { apiError } from '../config/api-error.js';
import { slotWindow } from '../doctors/slot-window.js';
import type { Slot } from '../integrations/ports/scheduling.port.js';

const MAX_NEXT_SLOTS = 5;

/** Where and how the patient wants to see the doctor. */
export type Place = Pick<Slot, 'doctorId' | 'branchId' | 'mode'>;

@Injectable()
export class SlotService {
  constructor(private readonly schedule: OpenScheduleService) {}

  /** The slot if it is free, at this place and within the time that can be booked. */
  async findFree(place: Place, slotId: string): Promise<Slot | undefined> {
    return (await this.listFree(place)).find((slot) => slot.slotId === slotId);
  }

  /** The error for a slot that someone else has, with the next free ones at the same place. */
  async takenError(place: Place, slotId: string): Promise<HttpException> {
    const others = (await this.listFree(place)).filter((slot) => slot.slotId !== slotId);
    return apiError(HttpStatus.CONFLICT, 'SLOT_TAKEN', 'This time is no longer available.', {
      nextSlots: others.slice(0, MAX_NEXT_SLOTS),
    });
  }

  private listFree({ doctorId, branchId, mode }: Place): Promise<Slot[]> {
    return this.schedule.listSlots({ doctorId, branchId, mode, ...slotWindow() });
  }
}
