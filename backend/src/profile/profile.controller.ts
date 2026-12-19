import { Body, Controller, Get, Patch } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import { CurrentProfile, ProfileScoped } from '../auth/profile-access.guard.js';
import { FromRequest, type RequestInfo } from '../auth/request-info.js';
import type { SignedIn } from '../auth/session.service.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import {
  ProfileService,
  profileUpdateSchema,
  type ProfileUpdate,
  type ProfileView,
} from './profile.service.js';

/** The profile named in the `X-Profile-Id` header: the patient's own, or a family member's. */
@ProfileScoped()
@Controller('profile')
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  get(@CurrentProfile() profileId: string): Promise<ProfileView> {
    return this.profiles.get(profileId);
  }

  @Patch()
  update(
    @CurrentUser() user: SignedIn,
    @CurrentProfile() profileId: string,
    @Body(new ZodBodyPipe(profileUpdateSchema)) body: ProfileUpdate,
    @FromRequest() info: RequestInfo,
  ): Promise<ProfileView> {
    return this.profiles.update(user.accountId, profileId, body, info);
  }
}
