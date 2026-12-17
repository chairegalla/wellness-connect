export interface PushMessage {
  deviceToken: string;
  title: string;
  body: string;
  /** Routing data only, such as a screen and an ID. Never put health information in a push message. */
  data?: Record<string, string>;
}

export interface PushResult {
  deviceToken: string;
  /** `invalid-token` means the app was uninstalled or the token expired: delete the token. */
  status: 'sent' | 'invalid-token' | 'failed';
}

/** Remote push through Expo Notifications (FCM and APNs). */
export abstract class PushSender {
  abstract send(messages: PushMessage[]): Promise<PushResult[]>;
}
