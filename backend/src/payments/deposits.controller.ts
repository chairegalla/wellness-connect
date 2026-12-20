import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import { CurrentProfile, ProfileScoped } from '../auth/profile-access.guard.js';
import type { SignedIn } from '../auth/session.service.js';
import { DepositService } from './deposit.service.js';

/** The advance deposits asked of the patient or family member the request is about. */
@Controller('deposits')
@ProfileScoped()
export class DepositsController {
  constructor(private readonly deposits: DepositService) {}

  @Get()
  async list(@CurrentUser() { accountId }: SignedIn, @CurrentProfile() profileId: string) {
    return { deposits: await this.deposits.list({ accountId, profileId }) };
  }
}
