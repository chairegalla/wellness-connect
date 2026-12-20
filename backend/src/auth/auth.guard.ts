import {
  Injectable,
  createParamDecorator,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { PUBLIC_ROUTE } from './public.decorator.js';
import { SessionService, sessionEnded, type SignedIn } from './session.service.js';
import { StepUpService } from './step-up.service.js';

export type AuthenticatedRequest = Request & {
  signedIn?: SignedIn;
  /** The PIN or the fingerprint was checked in the last 5 minutes. */
  isSteppedUp?: boolean;
};

/** The account and session that made the request. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const { signedIn } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!signedIn) throw new Error('CurrentUser was used on a public route');
  return signedIn;
});

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly stepUp: StepUpService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? '')?.[1];
    if (!token) throw sessionEnded();
    request.signedIn = await this.sessions.authenticate(token);
    request.isSteppedUp = await this.stepUp.isValid(request.signedIn, request.get('x-step-up'));
    return true;
  }
}
