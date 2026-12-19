import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { SmsSender, type SmsMessage } from '../ports/sms.port.js';

/** Sends no SMS. Keeps the messages in memory so tests can read them. */
@Injectable()
export class MockSmsAdapter implements SmsSender {
  readonly sent: SmsMessage[] = [];

  async send(message: SmsMessage): Promise<{ messageId: string }> {
    this.sent.push(message);
    return { messageId: randomUUID() };
  }
}
