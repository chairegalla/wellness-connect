import type { TFunction } from 'i18next';
import { ApiError } from '@/lib/api';

const KNOWN_CODES = new Set([
  'OTP_INCORRECT',
  'OTP_EXPIRED',
  'OTP_LOCKED',
  'OTP_LIMIT_REACHED',
  'OTP_NOT_SENT',
  'VERIFICATION_EXPIRED',
  'CONSENT_REQUIRED',
  'RECORD_NEEDS_REVIEW',
  'BRANCH_NOT_FOUND',
  'HOSPITAL_UNAVAILABLE',
  'SAME_MOBILE',
  'MOBILE_IN_USE',
  'EXPORT_NOT_AVAILABLE',
  'FAMILY_LIMIT_REACHED',
  'FAMILY_REQUEST_EXPIRED',
  'ALREADY_LINKED',
  'MEMBER_HAS_MOBILE',
  'MEMBER_NOT_FOUND',
  'PROFILE_NOT_LINKED',
  'CONSENT_NOT_NEEDED',
  'NOT_THEIR_NUMBER',
  'ACCESS_NOT_FOUND',
  'DOCTOR_NOT_FOUND',
  'APPOINTMENT_NOT_FOUND',
  'APPOINTMENT_NOT_CHANGEABLE',
  'TOO_LATE_TO_CHANGE',
  'FEE_DIFFERS',
  'APPOINTMENT_CHANGED',
  'RECORD_NOT_FOUND',
  'BILL_NOT_FOUND',
  'DEPOSIT_NOT_FOUND',
  'PAYMENT_NOT_FOUND',
  'NOTHING_DUE',
  'AMOUNT_TOO_LOW',
  'AMOUNT_TOO_HIGH',
  'HOLD_EXPIRED',
  'HOLD_NOT_FOUND',
  'PAYMENT_IN_PROGRESS',
  'PAYMENTS_UNAVAILABLE',
  'RECEIPT_NOT_AVAILABLE',
  'DOCUMENT_NOT_READY',
  'REPORT_NOT_RELEASED',
  'PRESCRIPTION_ENDED',
  'MEDICATION_NOT_FOUND',
  'POLICY_NOT_FOUND',
  'INSURER_NOT_FOUND',
  'POLICY_ID_USED',
  'CLAIM_CLOSED',
  'FILE_TOO_LARGE',
  'FILE_TYPE_NOT_ALLOWED',
  'MEDICINE_NOT_FOUND',
  'PRESCRIPTION_REQUIRED',
  'UPLOAD_NOT_FOUND',
  'PHARMACY_CLOSED',
  'COUNTER_ONLY_ITEMS',
  'OUT_OF_STOCK',
  'PICKUP_ONLY_ITEMS',
  'OUTSIDE_DELIVERY_AREA',
  'BELOW_MINIMUM_ORDER',
  'ORDER_NOT_FOUND',
  'ORDER_ID_USED',
  'UPLOAD_ID_USED',
  'ORDER_PACKED',
  'ORDER_NOT_CHANGEABLE',
  'ORDER_NOT_PAYABLE',
  'SUBSTITUTE_NOT_FOUND',
  'SUBSTITUTE_CLOSED',
  'CLAIM_PACK_NOT_AVAILABLE',
  'VISIT_NOT_FOUND',
  'JOIN_TOO_EARLY',
  'VISIT_OVER',
  'DOCTOR_MISSED_VISIT',
  'DEVICE_NOT_FOUND',
  'STEP_UP_REQUIRED',
  'STEP_UP_NOT_SET',
  'INVALID_REQUEST',
]);

/** Explains an error in the patient's language. The server's own text is never shown. */
export function errorText(t: TFunction, error: unknown): string {
  if (!(error instanceof ApiError)) return t('errors.generic');
  if (error.status === undefined) return t('errors.network');
  if (!error.body || !KNOWN_CODES.has(error.body.code)) return t('errors.generic');
  const { code, attemptsRemaining, retryAfterSeconds } = error.body;
  if (code === 'OTP_INCORRECT') return t('errors.OTP_INCORRECT', { count: attemptsRemaining ?? 0 });
  if (code === 'OTP_LOCKED' || code === 'OTP_LIMIT_REACHED') {
    return t(`errors.${code}`, { count: Math.ceil((retryAfterSeconds ?? 900) / 60) });
  }
  return t(`errors.${code}`);
}
