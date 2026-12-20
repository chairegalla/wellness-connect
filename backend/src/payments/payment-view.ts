import type { PaymentAttempt, Refund } from '../generated/prisma/client.js';
import type { Branch } from '../integrations/ports/scheduling.port.js';

export type PaymentRow = PaymentAttempt & { refunds: Refund[] };
export type BranchSummary = Pick<Branch, 'branchId' | 'name' | 'city' | 'address' | 'phone'>;

const STATUS = { PENDING: 'processing', PAID: 'paid', FAILED: 'failed' } as const;
const OUTCOME = { RECORDED: 'recorded', BOOKED: 'booked', REFUNDED: 'refunded' } as const;
const FAILURE: Record<string, 'declined' | 'cancelled' | 'expired'> = {
  DECLINED: 'declined',
  CANCELLED: 'cancelled',
  EXPIRED: 'expired',
};

/** A payment as the app sees it. `checkoutKey` only for the account that may go on paying. */
export function describePayment(payment: PaymentRow, branches: Branch[], checkoutKey?: string) {
  const { status, outcome, gatewayOrderId, expiresAt } = payment;
  const isOpen = status === 'PENDING' && gatewayOrderId && expiresAt && checkoutKey;
  return {
    paymentId: payment.id,
    purpose: payment.purpose,
    targetId: payment.targetId,
    branch: describeBranch(payment.branchId, branches),
    amountPaise: payment.amountPaise,
    status: STATUS[status],
    failure: status === 'FAILED' ? (FAILURE[payment.failureReason ?? ''] ?? 'declined') : null,
    outcome: status !== 'PAID' ? null : outcome ? OUTCOME[outcome] : ('pending' as const),
    appointmentId: payment.appointmentId,
    method: payment.method,
    startedAt: payment.createdAt.toISOString(),
    paidAt: payment.paidAt?.toISOString() ?? null,
    document: documentOf(payment),
    refund: describeRefunds(payment.refunds),
    checkout: isOpen
      ? { gatewayOrderId, key: checkoutKey, expiresAt: expiresAt.toISOString() }
      : null,
  };
}

/** The PDF there is for a payment. None until the money has been put to its use. */
export function documentOf({
  status,
  outcome,
  hasTaxInvoice,
}: PaymentAttempt): 'receipt' | 'tax-invoice' | null {
  if (status !== 'PAID' || (outcome !== 'RECORDED' && outcome !== 'BOOKED')) return null;
  return hasTaxInvoice ? 'tax-invoice' : 'receipt';
}

export function describeBranch(branchId: string, branches: Branch[]): BranchSummary | null {
  const branch = branches.find((item) => item.branchId === branchId);
  if (!branch) return null;
  const { name, city, address, phone } = branch;
  return { branchId, name, city, address, phone };
}

function describeRefunds(refunds: Refund[]) {
  if (refunds.length === 0) return null;
  const isFailed = refunds.some(({ status }) => status === 'FAILED');
  const isDone = refunds.every(({ status }) => status === 'PROCESSED');
  const times = refunds.map(({ processedAt }) => processedAt?.getTime() ?? 0);
  return {
    amountPaise: refunds.reduce((sum, { amountPaise }) => sum + amountPaise, 0),
    status: isFailed ? ('failed' as const) : isDone ? ('processed' as const) : ('started' as const),
    processedAt: isDone ? new Date(Math.max(...times)).toISOString() : null,
  };
}
