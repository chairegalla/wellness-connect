import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

const MAX_DEVICE_ID_LENGTH = 100;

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

/** Which phone a code is asked from, to limit how many it gets. Anyone can make up a device ID. */
export interface PhoneInfo {
  deviceId?: string;
  ipAddress?: string;
}

/** Passes a `PhoneInfo` to a controller method. */
export const FromPhone = createParamDecorator(
  (_data: unknown, context: ExecutionContext): PhoneInfo => {
    const request = context.switchToHttp().getRequest<Request>();
    const deviceId = request.get('X-Device-Id')?.slice(0, MAX_DEVICE_ID_LENGTH);
    return { deviceId, ipAddress: request.ip };
  },
);
