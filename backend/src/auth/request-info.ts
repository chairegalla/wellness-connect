import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/** Where a request came from, for the audit log. */
export interface RequestInfo {
  requestId?: string;
  ipAddress?: string;
}

/** Passes a `RequestInfo` to a controller method. */
export const FromRequest = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestInfo => {
    const { id, ip } = context.switchToHttp().getRequest<Request & { id?: unknown }>();
    return { requestId: typeof id === 'string' ? id : undefined, ipAddress: ip };
  },
);
