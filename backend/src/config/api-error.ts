import { HttpException, type HttpStatus } from '@nestjs/common';

/**
 * An error the app can act on. `code` is part of the API; the app shows its own translated text for
 * it, and `message` is the fallback. Never put personal data in either.
 */
export function apiError(
  status: HttpStatus,
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): HttpException {
  return new HttpException({ code, message, ...details }, status);
}
