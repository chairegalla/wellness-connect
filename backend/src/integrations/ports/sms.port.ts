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
  /**
   * "The hospital had to cancel the appointment with {doctor} on {time}. Anything you paid is
   * refunded in full. Open the Wellness Hospitals app to see other times."
   */
  'appointment-cancelled': { doctor: string; time: string };
  /**
   * "The hospital moved the appointment with {doctor} to {time}. Open the Wellness Hospitals app to
   * accept the new time, or to cancel with a full refund."
   */
  'appointment-moved': { doctor: string; time: string };
  /**
   * "Your Wellness Hospitals account was signed in on a new device: {device}, {time}. Not you? Open
   * the app, then Profile, Signed-in devices, to sign it out."
   */
  'new-device': { device: string; time: string };
  /**
   * "To keep your Wellness Hospitals account safe, we signed it out on all devices. Sign in again in
   * the app with your mobile number."
   */
  'signed-out-everywhere': Record<string, never>;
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
