import { Injectable } from '@nestjs/common';
import { PushSender, type PushMessage, type PushResult } from '../ports/push.port.js';

/** Sends nothing. Tokens starting with `invalid` act like uninstalled apps. */
@Injectable()
export class MockPushAdapter implements PushSender {
  readonly sent: PushMessage[] = [];

  async send(messages: PushMessage[]): Promise<PushResult[]> {
    return messages.map((message) => {
      if (message.deviceToken.startsWith('invalid')) {
        return { deviceToken: message.deviceToken, status: 'invalid-token' };
      }
      this.sent.push(message);
      return { deviceToken: message.deviceToken, status: 'sent' };
    });
  }
}
