/**
 * The texts the backend can send, with the values each one needs. Indian operators deliver only
 * texts that were registered beforehand, so an adapter maps each name to its registered template.
 */
export interface SmsTemplates {
  /** "Your refund of Rs {amount} has been started." */
  'refund-started': { amount: string };
  /** "We could not start your refund of Rs {amount}. Our billing team will contact you." */
  'refund-delayed': { amount: string };
  /**
   * "You are 18 now, so your family can no longer see your records in the Wellness Hospitals app.
   * Register in the app with this number to manage them yourself."
   */
  'manage-own-records': Record<string, never>;
}

export type SmsMessage = {
  [Template in keyof SmsTemplates]: {
    /** Mobile number in E.164 form. */
    mobile: string;
    template: Template;
    values: SmsTemplates[Template];
  };
}[keyof SmsTemplates];

/** Service messages by SMS. One-time passwords go through `OtpSender`. Never health information. */
export abstract class SmsSender {
  abstract send(message: SmsMessage): Promise<{ messageId: string }>;
}
