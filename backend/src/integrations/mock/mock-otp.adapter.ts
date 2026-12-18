import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { OtpSender, type OtpMessage } from '../ports/otp.port.js';

/** Sends no SMS. Keeps the messages in memory so tests and local development can read the code. */
@Injectable()
export class MockOtpAdapter implements OtpSender {
  readonly sent: OtpMessage[] = [];

  async send(message: OtpMessage): Promise<{ messageId: string }> {
    this.sent.push(message);
    return { messageId: randomUUID() };
  }
}
