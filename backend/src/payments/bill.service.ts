import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { BillingPort, type Bill } from '../integrations/ports/billing.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { dueOf, PayableService, type Payer } from './payable.service.js';
import { describeBranch } from './payment-view.js';
import { PaymentService } from './payment.service.js';

/** Bills as the patient sees them. The hospital system owns them; nothing is kept. */
@Injectable()
export class BillService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingPort,
    private readonly scheduling: SchedulingPort,
    private readonly payables: PayableService,
    private readonly payments: PaymentService,
  ) {}

  /** The bills of every branch, latest first. */
  async list(profileId: string) {
    const { hisPatientId } = await this.prisma.profile.findUniqueOrThrow({
      where: { id: profileId },
    });
    const bills = (await this.billing.listBills(hisPatientId))
      .filter(({ status }) => status !== 'cancelled')
      .sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt));
    const all = await this.describe(bills);
    return {
      outstanding: all.filter(({ duePaise }) => duePaise > 0),
      paid: all.filter(({ duePaise }) => duePaise === 0),
    };
  }

  /** One bill with the payments made for it in the app. */
  async get(payer: Payer, billId: string) {
    const bill = await this.payables.ownBill(payer.profileId, billId);
    const [[details], payments] = await Promise.all([
      this.describe([bill]),
      this.payments.list(payer, { purpose: 'BILL', targetId: billId }),
    ]);
    return { ...details!, payments };
  }

  private async describe(bills: Bill[]) {
    const ids = bills.map(({ billId }) => billId);
    const [branches, inProgress] = await Promise.all([
      this.scheduling.listBranches(),
      this.payments.inProgress('BILL', ids),
    ]);
    return bills.map((bill) => {
      const { billId, kind, issuedAt, totalPaise, insuranceCoveredPaise, paidPaise } = bill;
      const duePaise = dueOf(bill);
      const unpaid = paidPaise > 0 ? ('part-paid' as const) : ('open' as const);
      return {
        billId,
        kind,
        branch: describeBranch(bill.branchId, branches),
        admissionId: bill.admissionId ?? null,
        issuedAt,
        status: duePaise === 0 ? ('paid' as const) : unpaid,
        lines: bill.lines.map(({ description, amountPaise, gstPercent, gstPaise }) => ({
          description,
          amountPaise,
          gstPercent,
          gstPaise,
        })),
        totalPaise,
        insuranceCoveredPaise,
        deposits: bill.deposits.map(({ depositId, amountPaise }) => ({ depositId, amountPaise })),
        paidPaise,
        duePaise,
        minimumPaise: this.payables.minimumOf(duePaise),
        paymentInProgressId: inProgress.get(billId) ?? null,
      };
    });
  }
}
