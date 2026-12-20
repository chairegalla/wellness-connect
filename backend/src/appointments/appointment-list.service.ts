import { Injectable } from '@nestjs/common';
import { startOfIndianDay } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  SchedulingPort,
  type Branch,
  type Doctor,
  type HisAppointment,
  type HisAppointmentStatus,
} from '../integrations/ports/scheduling.port.js';

export type AppointmentStatus = 'confirmed' | 'checked-in' | 'completed' | 'cancelled' | 'no-show';

export interface AppointmentDetails extends Pick<
  HisAppointment,
  'appointmentId' | 'mode' | 'startsAt' | 'endsAt'
> {
  status: AppointmentStatus;
  /** Null when the doctor is no longer at the hospital. */
  doctor: Pick<Doctor, 'doctorId' | 'name' | 'specialty'> | null;
  branch: Pick<Branch, 'branchId' | 'name' | 'city' | 'address' | 'phone'> | null;
}

const STATUS: Record<HisAppointmentStatus, AppointmentStatus> = {
  booked: 'confirmed',
  'checked-in': 'checked-in',
  'in-consultation': 'checked-in',
  completed: 'completed',
  cancelled: 'cancelled',
  'no-show': 'no-show',
};

/** Appointments as the patient sees them. The hospital system owns them; nothing is kept. */
@Injectable()
export class AppointmentListService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingPort,
  ) {}

  /** Upcoming ones soonest first, and past ones latest first. */
  async list(
    profileId: string,
  ): Promise<{ upcoming: AppointmentDetails[]; past: AppointmentDetails[] }> {
    const { hisPatientId } = await this.prisma.profile.findUniqueOrThrow({
      where: { id: profileId },
    });
    const now = Date.now();
    const all = await this.describe(await this.scheduling.listAppointments(hisPatientId));
    all.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    return {
      upcoming: all.filter((item) => isUpcoming(item, now)),
      past: all.filter((item) => !isUpcoming(item, now)).reverse(),
    };
  }

  /** Adds the doctor and branch, and puts the status in the app's words. */
  async describe(appointments: HisAppointment[]): Promise<AppointmentDetails[]> {
    if (appointments.length === 0) return [];
    const doctorIds = [...new Set(appointments.map(({ doctorId }) => doctorId))];
    const [branches, doctors] = await Promise.all([
      this.scheduling.listBranches(),
      Promise.all(doctorIds.map((id) => this.scheduling.getDoctor(id))),
    ]);
    return appointments.map(
      ({ appointmentId, doctorId, branchId, mode, startsAt, endsAt, status }) => {
        const doctor = doctors.find((item) => item?.doctorId === doctorId);
        const branch = branches.find((item) => item.branchId === branchId);
        return {
          appointmentId,
          status: STATUS[status],
          mode,
          startsAt,
          endsAt,
          doctor: doctor ? { doctorId, name: doctor.name, specialty: doctor.specialty } : null,
          branch: branch
            ? {
                branchId,
                name: branch.name,
                city: branch.city,
                address: branch.address,
                phone: branch.phone,
              }
            : null,
        };
      },
    );
  }
}

function isUpcoming({ status, startsAt, endsAt }: AppointmentDetails, now: number): boolean {
  if (status === 'confirmed') return Date.parse(endsAt) > now;
  // A patient who has arrived may be seen later than planned, but not on another day.
  return status === 'checked-in' && Date.parse(startsAt) >= startOfIndianDay(now);
}
