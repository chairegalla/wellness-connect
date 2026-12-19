import { eighteenthBirthday } from '../config/age.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const CONSENT_DAYS = 90;
/** The least time to answer, when the member's number became known late. */
const MIN_NOTICE_DAYS = 30;

/** When access to someone who was added as a child ends, unless they agree to keep it. */
export function consentDeadline(dateOfBirth: Date, now = new Date()): Date {
  const regular = eighteenthBirthday(dateOfBirth).getTime() + CONSENT_DAYS * DAY_MS;
  return new Date(Math.max(regular, now.getTime() + MIN_NOTICE_DAYS * DAY_MS));
}
