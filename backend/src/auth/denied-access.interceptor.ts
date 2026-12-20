import {
  HttpException,
  HttpStatus,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, from, map, type Observable } from 'rxjs';
import type { AuthenticatedRequest } from './auth.guard.js';
import { DeniedAccessService } from './denied-access.service.js';

/** These are the same for everyone, so asking for one that does not exist is no security event. */
const PUBLIC_DATA = ['DOCTOR_NOT_FOUND'];
/** Refusals about a patient's data that do not have the status 404. */
const ALSO_DENIED = ['UPLOAD_NOT_FOUND'];

/**
 * Covers the whole API: whenever a signed-in patient gets a "not found", it is logged as a security
 * event. So a new route only has to give the right answer.
 */
@Injectable()
export class DeniedAccessInterceptor implements NestInterceptor {
  constructor(private readonly denied: DeniedAccessService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        const request = context
          .switchToHttp()
          .getRequest<AuthenticatedRequest & { id?: unknown }>();
        const { signedIn, id, ip: ipAddress } = request;
        const code = codeOf(error);
        if (!signedIn || !isDenied(error, code)) throw error;
        const kind = code.toLowerCase().replace(/_not_found$/, '');
        const requestId = typeof id === 'string' ? id : undefined;
        const info = { requestId, ipAddress };
        return from(this.denied.record(signedIn.accountId, kind, idsIn(request), info)).pipe(
          map(() => {
            throw error;
          }),
        );
      }),
    );
  }
}

function codeOf(error: unknown): string {
  const body = error instanceof HttpException ? error.getResponse() : undefined;
  return typeof body === 'object' && 'code' in body ? String(body.code) : 'record';
}

function isDenied(error: unknown, code: string): boolean {
  if (!(error instanceof HttpException) || PUBLIC_DATA.includes(code)) return false;
  return error.getStatus() === HttpStatus.NOT_FOUND || ALSO_DENIED.includes(code);
}

/** The IDs in the address, and those in the body: the values of `targetId`, `uploadIds` and so on. */
function idsIn({ params, body }: AuthenticatedRequest): string[] {
  const inBody = Object.entries((body ?? {}) as Record<string, unknown>)
    .filter(([name]) => /Ids?$/.test(name))
    .flatMap(([, value]) => value);
  return [...Object.values(params), ...inBody].filter((value) => typeof value === 'string');
}
