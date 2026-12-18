export type OtpPurpose = 'sign-in' | 'registration' | 'mobile-change' | 're-authentication';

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
