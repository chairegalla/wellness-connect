import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestInfo } from '../auth/request-info.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { PaymentAttempt, Profile } from '../generated/prisma/client.js';
import { BillingPort } from '../integrations/ports/billing.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import type { Payer } from './payable.service.js';
import { describeBranch, documentOf } from './payment-view.js';
import { buildReceipt, buildTaxInvoice } from './receipt-pdf.js';

/** The PDF for a payment: from the hospital system where it has one, and otherwise made here. */
@Injectable()
export class ReceiptService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly billing: BillingPort,
    private readonly scheduling: SchedulingPort,
  ) {}

  async get(
    { accountId, profileId }: Payer,
    paymentId: string,
    info: RequestInfo,
  ): Promise<{ fileName: string; data: Uint8Array }> {
    const payment = await this.prisma.paymentAttempt.findUnique({
      where: { id: paymentId, profileId },
      include: { profile: true },
    });
    if (!payment) {
      throw apiError(HttpStatus.NOT_FOUND, 'PAYMENT_NOT_FOUND', 'This payment was not found.');
    }
    const document = documentOf(payment);
    if (!document) {
      throw apiError(
        HttpStatus.CONFLICT,
        'RECEIPT_NOT_AVAILABLE',
        'There is no receipt for this payment.',
      );
    }
    const data = await this.build(payment, payment.profile!);
    await this.audit.record({
      actor: { type: 'ACCOUNT', id: accountId },
      action: 'receipt.downloaded',
      profileId,
      entity: { type: 'payment', id: paymentId },
      ...info,
    });
    return { fileName: `${document}-${paymentId}.pdf`, data };
  }

  private async build(payment: PaymentAttempt, { fullName }: Profile): Promise<Uint8Array> {
    const content = {
      branch: describeBranch(payment.branchId, await this.scheduling.listBranches()),
      patientName: fullName,
      amountPaise: payment.amountPaise,
      method: payment.method,
      gatewayPaymentId: payment.gatewayPaymentId!,
      paidAt: payment.paidAt!,
    };
    if (payment.hasTaxInvoice) {
      const bill = await this.billing.getBill(payment.targetId);
      if (bill) return buildTaxInvoice({ ...content, bill });
    }
    if (payment.hisReceiptId) {
      return (await this.billing.getReceiptPdf(payment.hisReceiptId)).data;
    }
    const paidFor =
      payment.purpose === 'PHARMACY_ORDER'
        ? `Medicines, order ${payment.targetId}`
        : `Consultation fee, booking ${payment.appointmentId}`;
    return buildReceipt({ ...content, receiptNumber: payment.id, paidFor });
  }
}
