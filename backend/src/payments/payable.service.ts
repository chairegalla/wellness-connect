import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { apiError } from '../config/api-error.js';
import { countFromEnv } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { PaymentPurpose } from '../generated/prisma/client.js';
import { BillingPort, type AdvanceDeposit, type Bill } from '../integrations/ports/billing.port.js';
import { OrderBalanceService } from '../pharmacy/order-balance.service.js';

export type PayablePurpose = PaymentPurpose;

/** The signed-in account, and the person it is acting for. */
export interface Payer {
  accountId: string;
  profileId: string;
}

/** What can be paid right now. */
export interface Payable {
  branchId: string;
  /** 0 when there is nothing left to pay. */
  duePaise: number;
  /** The least that can be paid at a time. */
  minimumPaise: number;
  hasTaxInvoice: boolean;
  /** When a held slot is released, or an unpaid order given up. Null for anything else. */
  closesAt: Date | null;
}

/** Finds what a payment is for. Something of another patient is answered as if it did not exist. */
@Injectable()
export class PayableService {
  private readonly minPartPaise = countFromEnv('MIN_PART_PAYMENT_RUPEES', 100) * 100;

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingPort,
    private readonly orders: OrderBalanceService,
  ) {}

  find(payer: Payer, purpose: PayablePurpose, targetId: string): Promise<Payable> {
    if (purpose === 'BILL') return this.bill(payer, targetId);
    if (purpose === 'PHARMACY_ORDER') return this.order(payer, targetId);
    return purpose === 'DEPOSIT' ? this.deposit(payer, targetId) : this.hold(payer, targetId);
  }

  /** A part of a bill or deposit can be paid, but not less than this, unless less is due. */
  minimumOf(duePaise: number): number {
    return Math.min(this.minPartPaise, duePaise);
  }

  async ownBill(profileId: string, billId: string): Promise<Bill> {
    const [{ hisPatientId }, bill] = await Promise.all([
      this.prisma.profile.findUniqueOrThrow({ where: { id: profileId } }),
      this.billing.getBill(billId),
    ]);
    if (bill?.patientId !== hisPatientId || bill.status === 'cancelled') {
      throw apiError(HttpStatus.NOT_FOUND, 'BILL_NOT_FOUND', 'This bill was not found.');
    }
    return bill;
  }

  private async bill({ profileId }: Payer, billId: string): Promise<Payable> {
    const bill = await this.ownBill(profileId, billId);
    const duePaise = dueOf(bill);
    return {
      branchId: bill.branchId,
      duePaise,
      minimumPaise: this.minimumOf(duePaise),
      hasTaxInvoice: bill.lines.some(({ gstPaise }) => gstPaise > 0),
      closesAt: null,
    };
  }

  private async deposit({ profileId }: Payer, depositId: string): Promise<Payable> {
    const { hisPatientId } = await this.prisma.profile.findUniqueOrThrow({
      where: { id: profileId },
    });
    const deposits = await this.billing.listAdvanceDeposits(hisPatientId);
    const deposit = deposits.find((item) => item.depositId === depositId);
    if (!deposit) {
      throw apiError(HttpStatus.NOT_FOUND, 'DEPOSIT_NOT_FOUND', 'This request was not found.');
    }
    const duePaise = depositDueOf(deposit);
    return {
      branchId: deposit.branchId,
      duePaise,
      minimumPaise: this.minimumOf(duePaise),
      hasTaxInvoice: false,
      closesAt: null,
    };
  }

  private async order({ profileId }: Payer, orderId: string): Promise<Payable> {
    const { branchId, duePaise, payBy } = await this.orders.due(profileId, orderId);
    return {
      branchId,
      duePaise,
      minimumPaise: duePaise,
      hasTaxInvoice: false,
      closesAt: payBy,
    };
  }

  private async hold({ accountId, profileId }: Payer, holdId: string): Promise<Payable> {
    const hold = z.uuid().safeParse(holdId).success
      ? await this.prisma.appointmentHold.findUnique({
          where: { id: holdId, accountId, profileId },
        })
      : null;
    if (!hold) {
      throw apiError(HttpStatus.NOT_FOUND, 'HOLD_NOT_FOUND', 'This booking was not found.');
    }
    const { branchId, status, prepayPaise, expiresAt } = hold;
    // Nothing is due once it is booked, or when the patient pays at the branch after all.
    const duePaise = status === 'BOOKED' ? 0 : (prepayPaise ?? 0);
    return {
      branchId,
      duePaise,
      minimumPaise: duePaise,
      hasTaxInvoice: false,
      closesAt: status === 'HELD' ? expiresAt : new Date(0),
    };
  }
}

/** A bill can be overpaid, for example when the insurer pays more than expected. */
export function dueOf({ balancePaise }: Pick<Bill, 'balancePaise'>): number {
  return Math.max(0, balancePaise);
}

/** After the final bill, what is left to pay is on that bill. */
export function depositDueOf({ status, requestedPaise, paidPaise }: AdvanceDeposit): number {
  return status === 'closed' ? 0 : Math.max(0, requestedPaise - paidPaise);
}
