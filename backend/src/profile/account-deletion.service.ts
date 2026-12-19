import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AuditService } from '../audit/audit.service.js';
import type { RequestInfo } from '../auth/request-info.js';
import { SessionService } from '../auth/session.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { PharmacyPort, type PharmacyOrder } from '../integrations/ports/pharmacy.port.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { addDeletionJob, DELETION_QUEUE } from './account-deletion.processor.js';

const ERASURE_DELAY_MS = 30 * 24 * 60 * 60 * 1000;
const CLOSED_ORDERS: PharmacyOrder['status'][] = ['delivered', 'cancelled'];

/** What the patient is shown before they confirm. */
export interface DeletionSummary {
  upcomingAppointments: Pick<
    HisAppointment,
    'appointmentId' | 'doctorId' | 'branchId' | 'mode' | 'startsAt'
  >[];
  openOrders: Pick<PharmacyOrder, 'orderId' | 'status' | 'placedAt'>[];
  familyProfiles: { id: string; fullName: string }[];
}

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    @InjectQueue(DELETION_QUEUE) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
    private readonly scheduling: SchedulingPort,
    private readonly pharmacy: PharmacyPort,
  ) {}

  /**
   * Covers the patient, and the family members that no other account can manage. The bookings of a
   * member shared with another account carry on, because that account keeps its access.
   */
  async summary(accountId: string): Promise<DeletionSummary> {
    const links = await this.prisma.profileLink.findMany({
      where: { accountId, endedAt: null },
      include: {
        profile: {
          include: { links: { where: { endedAt: null, accountId: { not: accountId } } } },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    const patientIds = links
      .filter(({ relationship, profile }) => relationship === 'SELF' || profile.links.length === 0)
      .map(({ profile }) => profile.hisPatientId);
    const [appointments, orders] = await Promise.all([
      Promise.all(patientIds.map((id) => this.scheduling.listAppointments(id))),
      Promise.all(patientIds.map((id) => this.pharmacy.listOrders(id))),
    ]);

    return {
      upcomingAppointments: appointments
        .flat()
        .filter(({ status, startsAt }) => status === 'booked' && Date.parse(startsAt) > Date.now())
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
        .map(({ appointmentId, doctorId, branchId, mode, startsAt }) => ({
          appointmentId,
          doctorId,
          branchId,
          mode,
          startsAt,
        })),
      openOrders: orders
        .flat()
        .filter(({ status }) => !CLOSED_ORDERS.includes(status))
        .map(({ orderId, status, placedAt }) => ({ orderId, status, placedAt })),
      familyProfiles: links
        .filter(({ relationship }) => relationship !== 'SELF')
        .map(({ profile }) => ({ id: profile.id, fullName: profile.fullName })),
    };
  }

  /**
   * Closes the account at once: no more sign-ins, every device signed out, every profile unlinked.
   * A job cancels and refunds bookings and orders right after this, so that it also works while the
   * hospital system is down. The app data is erased after the returned date. Hospital records are
   * not touched.
   */
  async request(accountId: string, info: RequestInfo): Promise<{ erasedAfter: string }> {
    const now = new Date();
    const dueAt = new Date(now.getTime() + ERASURE_DELAY_MS);
    const requestId = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.account.updateMany({
        where: { id: accountId, status: 'ACTIVE' },
        data: { status: 'DISABLED', disabledAt: now },
      });
      // The same request arrived twice, and the first one has done the work.
      if (count === 0) return null;
      await this.sessions.endAll(tx, accountId, 'ACCOUNT_DELETED');
      await tx.profileLink.updateMany({
        where: { accountId, endedAt: null },
        data: { endedAt: now, endReason: 'ACCOUNT_DELETED' },
      });
      await tx.consent.updateMany({
        where: { accountId, withdrawnAt: null },
        data: { withdrawnAt: now },
      });
      const request = await tx.dataRequest.create({ data: { accountId, type: 'DELETION', dueAt } });
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'account.deletion_requested',
          entity: { type: 'data_request', id: request.id },
          ...info,
        },
        tx,
      );
      return request.id;
    });
    if (requestId) {
      // Not awaited: the account is closed already, and the hourly sweep finds what is missed here.
      addDeletionJob(this.queue, 'settle', requestId).catch((error: unknown) => {
        this.logger.error({ requestId, err: error }, 'Could not queue the cancellations');
      });
    }
    return { erasedAfter: dueAt.toISOString() };
  }
}
