import { Injectable } from '@nestjs/common';
import { isUniqueViolation } from '../database/errors.js';
import { PrismaService } from '../database/prisma.service.js';
import { BillingPort, type AdvanceDeposit } from '../integrations/ports/billing.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import {
  NotificationService,
  type NewNotification,
} from '../notifications/notification.service.js';
import { depositDueOf, PayableService, type Payer } from './payable.service.js';
import { describeBranch } from './payment-view.js';
import { PaymentService } from './payment.service.js';
import { formatRupees } from './rupees.js';

/** Advance deposits that a branch asks for during an inpatient stay. The hospital owns them. */
@Injectable()
export class DepositService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingPort,
    private readonly scheduling: SchedulingPort,
    private readonly notifications: NotificationService,
    private readonly payables: PayableService,
    private readonly payments: PaymentService,
  ) {}

  /** The requests of one person with the payments made in the app, newest first. */
  async list(payer: Payer) {
    const { hisPatientId } = await this.prisma.profile.findUniqueOrThrow({
      where: { id: payer.profileId },
    });
    const deposits = await this.billing.listAdvanceDeposits(hisPatientId);
    deposits.sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));
    const ids = deposits.map(({ depositId }) => depositId);
    const [branches, inProgress, payments] = await Promise.all([
      this.scheduling.listBranches(),
      this.payments.inProgress('DEPOSIT', ids),
      this.payments.list(payer, { purpose: 'DEPOSIT', targetId: { in: ids } }),
    ]);
    return deposits.map((deposit) => {
      const { depositId, admissionId, admittedAt, requestedAt, requestedPaise, paidPaise } =
        deposit;
      const duePaise = depositDueOf(deposit);
      const isPaid = deposit.status === 'open' && duePaise === 0;
      return {
        depositId,
        admissionId,
        admittedAt,
        branch: describeBranch(deposit.branchId, branches),
        requestedAt,
        dueAt: deposit.dueAt ?? null,
        status: isPaid ? ('paid' as const) : deposit.status,
        requestedPaise,
        paidPaise,
        duePaise,
        minimumPaise: this.payables.minimumOf(duePaise),
        paymentInProgressId: inProgress.get(depositId) ?? null,
        payments: payments.filter(({ targetId }) => targetId === depositId),
      };
    });
  }

  /** Tells the linked accounts about requests that they have not heard of. Safe to repeat. */
  async announceNew(): Promise<void> {
    const open = (await this.billing.listOpenDeposits()).filter((item) => depositDueOf(item) > 0);
    const known = await this.prisma.depositNotice.findMany({
      where: { depositId: { in: open.map(({ depositId }) => depositId) } },
    });
    const knownIds = new Set(known.map(({ depositId }) => depositId));
    for (const deposit of open) {
      if (!knownIds.has(deposit.depositId)) await this.announce(deposit);
    }
  }

  private async announce(deposit: AdvanceDeposit): Promise<void> {
    const { depositId, patientId, branchId } = deposit;
    const profile = await this.prisma.profile.findUnique({
      where: { hisPatientId: patientId },
      include: { links: { where: { endedAt: null } } },
    });
    // Nobody uses the app for this patient. Someone may later, so nothing is saved.
    if (!profile || profile.links.length === 0) return;
    const branch = describeBranch(branchId, await this.scheduling.listBranches());
    // Without saying that the patient is in hospital, as others may see the phone.
    const body = [formatRupees(depositDueOf(deposit)), branch?.name].filter(Boolean).join(' · ');
    const messages = profile.links.map(({ accountId, relationship }): NewNotification => ({
      accountId,
      profileId: profile.id,
      category: 'PAYMENTS',
      title:
        relationship === 'SELF'
          ? 'Advance payment requested'
          : 'Advance payment requested for a family member',
      body,
      deepLink: `/deposit?id=${encodeURIComponent(depositId)}`,
    }));
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.depositNotice.create({ data: { depositId, profileId: profile.id } });
        for (const message of messages) await this.notifications.addToInbox(message, tx);
      });
    } catch (error) {
      // Another run was faster.
      if (isUniqueViolation(error)) return;
      throw error;
    }
    for (const message of messages) await this.notifications.sendPush(message);
  }
}
