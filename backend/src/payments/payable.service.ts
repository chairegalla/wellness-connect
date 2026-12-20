import { HttpStatus, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { BillingPort, type Bill } from '../integrations/ports/billing.port.js';

export type PayablePurpose = 'BILL' | 'APPOINTMENT';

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
  /** When a held slot is released. Null for anything else. */
  closesAt: Date | null;
}

/** Finds what a payment is for. Something of another patient is answered as if it did not exist. */
@Injectable()
export class PayableService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BillingPort,
  ) {}

  find(payer: Payer, purpose: PayablePurpose, targetId: string): Promise<Payable> {
    return purpose === 'BILL' ? this.bill(payer, targetId) : this.hold(payer, targetId);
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
    return { branchId: bill.branchId, duePaise: dueOf(bill), closesAt: null };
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
    return {
      branchId,
      // Nothing is due once it is booked, or when the patient pays at the branch after all.
      duePaise: status === 'BOOKED' ? 0 : (prepayPaise ?? 0),
      closesAt: status === 'HELD' ? expiresAt : new Date(0),
    };
  }
}

/** A bill can be overpaid, for example when the insurer pays more than expected. */
export function dueOf({ balancePaise }: Pick<Bill, 'balancePaise'>): number {
  return Math.max(0, balancePaise);
}
