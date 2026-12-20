import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { isInTimeToChange } from '../config/change-cutoff.js';
import { PrismaService } from '../database/prisma.service.js';
import { PortError } from '../integrations/ports/common.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { SmsSender } from '../integrations/ports/sms.port.js';
import { RefundService, type PaidItem } from '../payments/refund.service.js';
import { OrderDeskService } from '../pharmacy/order-desk.service.js';

const REASON = 'The patient deleted their account';

interface Item extends PaidItem {
  state: 'open' | 'cancelled' | 'closed';
  refundable: boolean;
  profileId: string;
  cancel: () => Promise<unknown>;
}

/** Cancels the bookings and orders of a deleted account and refunds them. Safe to repeat. */
@Injectable()
export class DeletionSettlementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly refunds: RefundService,
    private readonly scheduling: SchedulingPort,
    private readonly orders: OrderDeskService,
    private readonly sms: SmsSender,
  ) {}

  async settle(requestId: string): Promise<void> {
    const request = await this.prisma.dataRequest.findUnique({
      where: { id: requestId },
      include: { account: true },
    });
    if (request?.type !== 'DELETION' || request.status !== 'PENDING') return;
    const { accountId, account, requestedAt } = request;

    const batch = `deletion:${requestId}`;
    const items: Item[] = [];
    for (const profile of await this.coveredProfiles(accountId)) {
      items.push(...(await this.itemsOf(profile, requestedAt)));
    }
    // An earlier try may have prepared a refund for something that has since been delivered.
    await this.refunds.discard(
      batch,
      items.filter(({ state }) => state === 'closed'),
    );
    for (const item of items) {
      if (item.state === 'open') await this.cancel(batch, item);
    }
    const { startedPaise, failedPaise } = await this.refunds.send(batch);

    // Last, so that a repeat of this job seldom sends them twice.
    const mobile = account.mobile;
    if (mobile && startedPaise > 0) {
      const values = { amount: rupees(startedPaise) };
      await this.sms.send({ mobile, template: 'refund-started', values });
    }
    if (mobile && failedPaise > 0) {
      const values = { amount: rupees(failedPaise) };
      await this.sms.send({ mobile, template: 'refund-delayed', values });
    }
    await this.prisma.dataRequest.updateMany({
      where: { id: requestId, status: 'PENDING' },
      data: { status: 'IN_PROGRESS' },
    });
  }

  /**
   * The patient, and the family members no other account manages. A patient who has registered
   * again meanwhile is left out: what they booked since then is not part of this request.
   */
  private async coveredProfiles(accountId: string) {
    const links = await this.prisma.profileLink.findMany({
      where: { accountId, endReason: 'ACCOUNT_DELETED' },
      include: { profile: { include: { links: { where: { endedAt: null } } } } },
    });
    return links
      .filter(({ relationship, profile }) =>
        relationship === 'SELF'
          ? !profile.links.some((link) => link.relationship === 'SELF')
          : profile.links.length === 0,
      )
      .map(({ profile }) => profile);
  }

  private async itemsOf(
    { id: profileId, hisPatientId }: { id: string; hisPatientId: string },
    requestedAt: Date,
  ): Promise<Item[]> {
    const [appointments, orders, missed] = await Promise.all([
      this.scheduling.listAppointments(hisPatientId),
      this.prisma.pharmacyOrder.findMany({ where: { profileId } }),
      this.prisma.videoVisit.findMany({ where: { profileId, doctorMissedAt: { not: null } } }),
    ]);
    return [
      ...appointments.map(({ appointmentId: id, status, startsAt }): Item => {
        // Counted from the request, so that a delay on our side costs the patient nothing.
        const notice = Date.parse(startsAt) - requestedAt.getTime();
        // The doctor did not come, and the patient has not chosen another time or a refund.
        const isMissed = missed.some(
          (visit) =>
            visit.appointmentId === id && visit.startsAt.getTime() === Date.parse(startsAt),
        );
        const isOpen = status === 'booked' && (notice > 0 || isMissed);
        return {
          type: 'appointment',
          id,
          state: isOpen ? 'open' : status === 'cancelled' ? 'cancelled' : 'closed',
          refundable: isMissed || isInTimeToChange(startsAt, requestedAt.getTime()),
          profileId,
          cancel: () => this.scheduling.cancelAppointment(id, REASON),
        };
      }),
      ...orders.map(({ id, status }): Item => ({
        type: 'pharmacy_order',
        id,
        state: status === 'CANCELLED' ? 'cancelled' : status === 'DELIVERED' ? 'closed' : 'open',
        refundable: true,
        profileId,
        cancel: () => this.orders.cancel(id, 'PATIENT'),
      })),
    ];
  }

  private async cancel(batch: string, item: Item): Promise<void> {
    const { type, id, profileId } = item;
    if (item.refundable) await this.refunds.prepare(batch, item, REASON);
    let isCancelled = true;
    try {
      await item.cancel();
    } catch (error) {
      // Refused, for example because the order is already packed. It then simply goes ahead.
      if (!(error instanceof PortError) || error.code === 'UNAVAILABLE') throw error;
      isCancelled = false;
      await this.refunds.discard(batch, [item]);
    }
    await this.audit.record({
      actor: { type: 'SYSTEM', id: 'account-deletion' },
      action: `${type}.cancelled`,
      outcome: isCancelled ? 'SUCCESS' : 'FAILED',
      profileId,
      entity: { type, id },
    });
  }
}

function rupees(paise: number): string {
  return (paise / 100).toFixed(2);
}
