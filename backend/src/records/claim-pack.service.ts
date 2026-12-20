import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../config/api-error.js';
import { indianDate } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { PaymentAttempt } from '../generated/prisma/client.js';
import { BillingPort, type Bill } from '../integrations/ports/billing.port.js';
import { PortError, type DocumentFile } from '../integrations/ports/common.js';
import { RecordsPort, type Visit } from '../integrations/ports/records.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { describeBranch } from '../payments/payment-view.js';
import { buildBillPdf, buildReceipt } from '../payments/receipt-pdf.js';
import { buildClaimPack, UnreadableDocumentError, type PackDocument } from './claim-pack-pdf.js';
import { documentNotReady, RecordAccessService, type Viewer } from './record-access.service.js';
import { ReportReleasePolicy } from './report-release.js';

/** What was billed and paid for a visit. */
interface Charges {
  bills: Bill[];
  /** Consultation fees paid in the app, which need not be on a bill. */
  fees: PaymentAttempt[];
}

/**
 * The documents that an insurer needs to pay back a treatment that was not cashless, as one PDF.
 *
 * The hospital system links only the bill of an admission to its visit. Everything else belongs to
 * a visit if it is from the same branch and from the days of the visit.
 */
@Injectable()
export class ClaimPackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly records: RecordsPort,
    private readonly billing: BillingPort,
    private readonly scheduling: SchedulingPort,
    private readonly access: RecordAccessService,
    private readonly policy: ReportReleasePolicy,
  ) {}

  /** Whether the visit is over, paid by the patient alone, and nothing is left to pay. */
  async isAvailable(visit: Visit, profileId: string): Promise<boolean> {
    if (!visit.endedAt) return false;
    const { bills, fees } = await this.chargesOf(visit, profileId);
    return (
      bills.length + fees.length > 0 &&
      bills.every(
        ({ balancePaise, insuranceCoveredPaise }) =>
          balancePaise <= 0 && insuranceCoveredPaise === 0,
      )
    );
  }

  async download(viewer: Viewer, visitId: string): Promise<DocumentFile> {
    const visit = await this.access.requireOwn(viewer, this.records.getVisit(visitId));
    if (!(await this.isAvailable(visit, viewer.profileId))) {
      throw apiError(
        HttpStatus.CONFLICT,
        'CLAIM_PACK_NOT_AVAILABLE',
        'There are no claim documents for this visit.',
      );
    }
    const [{ fullName }, documents, branches] = await Promise.all([
      this.prisma.profile.findUniqueOrThrow({ where: { id: viewer.profileId } }),
      this.collect(visit, viewer.profileId),
      this.scheduling.listBranches(),
    ]);
    const data = await buildClaimPack({
      patientName: fullName,
      patientId: visit.patientId,
      branch: describeBranch(visit.branchId, branches),
      visitId,
      startedAt: new Date(visit.startedAt),
      endedAt: new Date(visit.endedAt!),
      documents,
    }).catch((error: unknown) => {
      if (error instanceof UnreadableDocumentError) throw documentNotReady();
      throw error;
    });
    await this.access.log(viewer, 'claim_pack.downloaded', visitId);
    const day = indianDate(Date.parse(visit.startedAt));
    return { fileName: `claim-documents-${day}.pdf`, contentType: 'application/pdf', data };
  }

  private async chargesOf(visit: Visit, profileId: string): Promise<Charges> {
    const isDuring = duringVisit(visit);
    const [allBills, appointments] = await Promise.all([
      this.billing.listBills(visit.patientId),
      visit.type === 'inpatient' ? [] : this.scheduling.listAppointments(visit.patientId),
    ]);
    const bills = allBills.filter((bill) => {
      if (bill.status === 'cancelled') return false;
      if (visit.type === 'inpatient') return bill.admissionId === visit.visitId;
      return !bill.admissionId && isDuring(bill.branchId, bill.issuedAt);
    });
    const ids = appointments
      .filter(
        ({ doctorId, branchId, startsAt }) =>
          doctorId === visit.doctorId && isDuring(branchId, startsAt),
      )
      .map(({ appointmentId }) => appointmentId);
    const fees = await this.prisma.paymentAttempt.findMany({
      where: {
        profileId,
        purpose: 'APPOINTMENT',
        appointmentId: { in: ids },
        status: 'PAID',
        outcome: 'BOOKED',
        refunds: { none: {} },
      },
      orderBy: { paidAt: 'asc' },
    });
    return { bills, fees };
  }

  /** In the order in which an insurer reads them. */
  private async collect(visit: Visit, profileId: string): Promise<PackDocument[]> {
    const { patientId } = visit;
    const isDuring = duringVisit(visit);
    const [{ bills, fees }, receipts, reports, prescriptions, branches, { fullName }] =
      await Promise.all([
        this.chargesOf(visit, profileId),
        this.billing.listReceipts(patientId),
        this.records.listReports(patientId),
        this.records.listPrescriptions(patientId),
        this.scheduling.listBranches(),
        this.prisma.profile.findUniqueOrThrow({ where: { id: profileId } }),
      ]);
    const billIds = new Set(bills.map(({ billId }) => billId));
    const depositIds = new Set(
      bills.flatMap(({ deposits }) => deposits.map(({ depositId }) => depositId)),
    );
    const ownReceipts = receipts.filter(({ target }) =>
      target.type === 'bill' ? billIds.has(target.billId) : depositIds.has(target.depositId),
    );
    // A sensitive report never goes into a file for an insurer, not even once it is released. The
    // app says so, and the patient can download it on its own.
    const ownReports = reports.filter(
      (report) =>
        isDuring(report.branchId, report.collectedAt) &&
        this.policy.statusOf(report) === 'final' &&
        !this.policy.isSensitive(report),
    );
    const ownPrescriptions = prescriptions.filter(({ branchId, issuedAt }) =>
      isDuring(branchId, issuedAt),
    );

    return Promise.all([
      ...bills.map(async (bill) => ({
        title: `Bill ${bill.billId}`,
        data: await buildBillPdf({
          bill,
          branch: describeBranch(bill.branchId, branches),
          patientName: fullName,
        }),
      })),
      ...ownReceipts.map(({ receiptId, amountPaise }) =>
        load(`Receipt ${receiptId}`, this.billing.getReceiptPdf(receiptId), amountPaise),
      ),
      ...fees.map(async (payment) => ({
        title: `Receipt ${payment.id}`,
        data: await buildReceipt({
          branch: describeBranch(payment.branchId, branches),
          patientName: fullName,
          amountPaise: payment.amountPaise,
          method: payment.method,
          gatewayPaymentId: payment.gatewayPaymentId!,
          paidAt: payment.paidAt!,
          receiptNumber: payment.id,
          paidFor: `Consultation fee, booking ${payment.appointmentId}`,
        }),
        amountPaise: payment.amountPaise,
      })),
      ...(visit.type === 'inpatient'
        ? [
            visit.hasDischargeSummary
              ? load('Discharge summary', this.records.getDischargeSummaryPdf(visit.visitId))
              : { title: 'Discharge summary', data: null },
          ]
        : []),
      ...ownReports.map(({ reportId, title }) =>
        load(`Report: ${title}`, this.records.getReportPdf(reportId)),
      ),
      ...ownPrescriptions.map(({ prescriptionId, issuedAt }) =>
        load(
          `Prescription of ${indianDate(Date.parse(issuedAt))}`,
          this.records.getPrescriptionPdf(prescriptionId),
        ),
      ),
    ]);
  }
}

/** Without data when the hospital has not made the document yet. */
async function load(
  title: string,
  file: Promise<DocumentFile>,
  amountPaise?: number,
): Promise<PackDocument> {
  try {
    return { title, data: (await file).data, amountPaise };
  } catch (error) {
    if (error instanceof PortError && error.code === 'NOT_FOUND') return { title, data: null };
    throw error;
  }
}

/** Whether something is from the same branch, and from a day of the visit in India. */
function duringVisit({ branchId, startedAt, endedAt }: Visit) {
  const first = indianDate(Date.parse(startedAt));
  const last = indianDate(Date.parse(endedAt ?? startedAt));
  return (ofBranch: string, time: string) => {
    const day = indianDate(Date.parse(time));
    return ofBranch === branchId && day >= first && day <= last;
  };
}
