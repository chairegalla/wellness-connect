import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { OtpSender, type OtpMessage } from '../ports/otp.port.js';

/** Sends no SMS. Keeps the messages in memory so tests can read the code. */
@Injectable()
export class MockOtpAdapter implements OtpSender {
  readonly sent: OtpMessage[] = [];

  async send(message: OtpMessage): Promise<{ messageId: string }> {
    this.sent.push(message);
    // Written straight to the terminal, because the logger would redact it. The codes are not real.
    if (process.env.OTP_MOCK_PRINT === 'true') {
      process.stdout.write(`[mock SMS] ${message.purpose} code: ${message.code}\n`);
    }
    return { messageId: randomUUID() };
  }
}
