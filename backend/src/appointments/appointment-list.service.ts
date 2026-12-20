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

export interface RefundSummary {
  amountPaise: number;
  /** `failed` means that the hospital's billing team has to handle it. */
  status: 'started' | 'processed' | 'failed';
}

export interface AppointmentDetails extends Pick<
  HisAppointment,
  'appointmentId' | 'mode' | 'startsAt' | 'endsAt'
> {
  status: AppointmentStatus;
  /** Null when the doctor is no longer at the hospital. */
  doctor: Pick<Doctor, 'doctorId' | 'name' | 'specialty'> | null;
  branch: Pick<Branch, 'branchId' | 'name' | 'city' | 'address' | 'phone'> | null;
  /** What is being paid back for a cancelled appointment. Null when nothing is. */
  refund: RefundSummary | null;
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
    const cancelled = appointments.filter(({ status }) => status === 'cancelled');
    const [branches, refunds, doctors] = await Promise.all([
      this.scheduling.listBranches(),
      this.refundsOf(cancelled.map(({ appointmentId }) => appointmentId)),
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
          refund: refunds.get(appointmentId) ?? null,
        };
      },
    );
  }

  private async refundsOf(appointmentIds: string[]): Promise<Map<string, RefundSummary>> {
    const summaries = new Map<string, RefundSummary>();
    if (appointmentIds.length === 0) return summaries;
    const payments = await this.prisma.paymentAttempt.findMany({
      where: { purpose: 'APPOINTMENT', appointmentId: { in: appointmentIds } },
      include: { refunds: true },
    });
    for (const id of appointmentIds) {
      const refunds = payments
        .filter(({ appointmentId }) => appointmentId === id)
        .flatMap((payment) => payment.refunds);
      if (refunds.length === 0) continue;
      const isFailed = refunds.some(({ status }) => status === 'FAILED');
      const isDone = refunds.every(({ status }) => status === 'PROCESSED');
      summaries.set(id, {
        amountPaise: refunds.reduce((sum, { amountPaise }) => sum + amountPaise, 0),
        status: isFailed ? 'failed' : isDone ? 'processed' : 'started',
      });
    }
    return summaries;
  }
}

function isUpcoming({ status, startsAt, endsAt }: AppointmentDetails, now: number): boolean {
  if (status === 'confirmed') return Date.parse(endsAt) > now;
  // A patient who has arrived may be seen later than planned, but not on another day.
  return status === 'checked-in' && Date.parse(startsAt) >= startOfIndianDay(now);
}
