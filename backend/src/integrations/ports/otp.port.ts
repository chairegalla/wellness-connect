export type OtpPurpose =
  | 'sign-in'
  | 'registration'
  | 'mobile-change'
  | 're-authentication'
  /** The account holder confirms adding a family member. */
  | 'family-confirm'
  /** The owner of a number lets another account see a record kept under it. */
  | 'family-link';

export interface OtpMessage {
  /** Mobile number in E.164 form. */
  mobile: string;
  code: string;
  purpose: OtpPurpose;
  /** The whole SMS. Phones offer to fill in the code because the text has "code" next to it. */
  text: string;
}

/**
 * Indian operators deliver only texts that were registered beforehand: register both of these. A
 * family member reads their code to the account holder, so theirs does not say to tell nobody.
 */
export function otpText(purpose: OtpPurpose, code: string): string {
  return purpose === 'family-link'
    ? `${code} is the code that lets a family member see your health records in the Wellness Hospitals app. Give it only to them, and only if you agree. It works for 5 minutes. Hospital staff never ask for it.`
    : `${code} is your Wellness Hospitals code. It works for 5 minutes. Do not share it with anyone. Hospital staff never ask for it.`;
}

/**
 * Delivers one-time passwords by SMS. The backend generates, hashes and checks the code;
 * a sender only delivers it and must never log it.
 */
export abstract class OtpSender {
  abstract send(message: OtpMessage): Promise<{ messageId: string }>;
}
