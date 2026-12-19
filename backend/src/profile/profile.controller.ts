import { Body, Controller, Get, Patch } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import { FromRequest, type RequestInfo } from '../auth/request-info.js';
import type { SignedIn } from '../auth/session.service.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import {
  ProfileService,
  profileUpdateSchema,
  type ProfileUpdate,
  type ProfileView,
} from './profile.service.js';

@Controller('profile')
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  get(@CurrentUser() user: SignedIn): Promise<ProfileView> {
    return this.profiles.get(user.accountId);
  }

  @Patch()
  update(
    @CurrentUser() user: SignedIn,
    @Body(new ZodBodyPipe(profileUpdateSchema)) body: ProfileUpdate,
    @FromRequest() info: RequestInfo,
  ): Promise<ProfileView> {
    return this.profiles.update(user.accountId, body, info);
  }
}
