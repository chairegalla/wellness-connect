import { HttpException, HttpStatus } from '@nestjs/common';

export class OtpIncorrectException extends HttpException {
  constructor(attemptsRemaining: number) {
    super(
      { code: 'OTP_INCORRECT', message: 'That code is not correct.', attemptsRemaining },
      HttpStatus.BAD_REQUEST,
    );
  }
}

/** The code is older than 5 minutes, was already used, was replaced, or was never sent. */
export class OtpExpiredException extends HttpException {
  constructor() {
    super(
      { code: 'OTP_EXPIRED', message: 'This code has expired. Request a new one.' },
      HttpStatus.BAD_REQUEST,
    );
  }
}

export class OtpLockedException extends HttpException {
  constructor(retryAfterSeconds: number) {
    super(
      {
        code: 'OTP_LOCKED',
        message: 'Too many incorrect codes. Try again later.',
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

/** Says the same for a number, a device and an address, so that nobody learns how to get around it. */
export class OtpLimitException extends HttpException {
  constructor(retryAfterSeconds: number) {
    super(
      {
        code: 'OTP_LIMIT_REACHED',
        message: 'Too many codes were requested. Try again later.',
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export class OtpNotSentException extends HttpException {
  constructor() {
    super(
      { code: 'OTP_NOT_SENT', message: 'We could not send the code. Try again.' },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}

export class VerificationExpiredException extends HttpException {
  constructor() {
    super(
      { code: 'VERIFICATION_EXPIRED', message: 'Verify your mobile number again.' },
      HttpStatus.BAD_REQUEST,
    );
  }
}
