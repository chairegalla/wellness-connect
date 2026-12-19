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
}

/**
 * Delivers one-time passwords by SMS. The backend generates, hashes and checks the code;
 * a sender only delivers it and must never log it.
 */
export abstract class OtpSender {
  abstract send(message: OtpMessage): Promise<{ messageId: string }>;
}
