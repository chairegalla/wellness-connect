import {
  applyDecorators,
  createParamDecorator,
  HttpStatus,
  Injectable,
  Logger,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { AuthenticatedRequest } from './auth.guard.js';

/** Names the person a request is about: the patient, or a family member. */
const PROFILE_HEADER = 'x-profile-id';

type ProfileRequest = AuthenticatedRequest & { profileId?: string };

/** Lets a request through only if its profile is linked to the signed-in account right now. */
@Injectable()
export class ProfileAccessGuard implements CanActivate {
  private readonly logger = new Logger(ProfileAccessGuard.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ProfileRequest>();
    const header = request.get(PROFILE_HEADER);
    if (!header) {
      // Never assumed to be the patient: the answer could then be about the wrong person.
      throw apiError(HttpStatus.BAD_REQUEST, 'PROFILE_REQUIRED', 'Choose a profile first.');
    }
    const { accountId } = request.signedIn!;
    const profileId = z.uuid().safeParse(header).data;
    const links = profileId
      ? await this.prisma.profileLink.count({ where: { accountId, profileId, endedAt: null } })
      : 0;
    if (!profileId || links === 0) {
      this.logger.warn({ accountId }, 'Security: access to a profile was denied');
      await this.audit.record({
        actor: { type: 'ACCOUNT', id: accountId },
        action: 'profile.access_denied',
        outcome: 'DENIED',
        entity: profileId ? { type: 'profile', id: profileId } : undefined,
        ipAddress: request.ip,
      });
      // The same answer whether or not the profile exists.
      throw apiError(
        HttpStatus.FORBIDDEN,
        'PROFILE_NOT_LINKED',
        'Your account has no access to this profile.',
      );
    }
    request.profileId = profileId;
    return true;
  }
}

/** For every route about one person's data. Read the profile with `@CurrentProfile()`. */
export const ProfileScoped = () => applyDecorators(UseGuards(ProfileAccessGuard));

/** The ID of the profile the request is about, which the account may access. */
export const CurrentProfile = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const { profileId } = context.switchToHttp().getRequest<ProfileRequest>();
  if (!profileId) throw new Error('CurrentProfile was used on a route without ProfileScoped');
  return profileId;
});
