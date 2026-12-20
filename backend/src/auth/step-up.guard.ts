import {
  applyDecorators,
  Injectable,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { AuthenticatedRequest } from './auth.guard.js';
import { stepUpRequired } from './step-up.service.js';

@Injectable()
export class StepUpGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { isSteppedUp } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!isSteppedUp) throw stepUpRequired();
    return true;
  }
}

/** For sensitive actions: they need the PIN or a fingerprint from the last 5 minutes. */
export const StepUp = () => applyDecorators(UseGuards(StepUpGuard));
