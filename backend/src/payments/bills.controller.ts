import { Controller, Get, Param } from '@nestjs/common';
import { CurrentUser } from '../auth/auth.guard.js';
import { CurrentProfile, ProfileScoped } from '../auth/profile-access.guard.js';
import type { SignedIn } from '../auth/session.service.js';
import { BillService } from './bill.service.js';

/** The bills of the patient or family member the request is about. */
@Controller('bills')
@ProfileScoped()
export class BillsController {
  constructor(private readonly bills: BillService) {}

  @Get()
  list(@CurrentProfile() profileId: string) {
    return this.bills.list(profileId);
  }

  @Get(':billId')
  get(
    @CurrentUser() { accountId }: SignedIn,
    @CurrentProfile() profileId: string,
    @Param('billId') billId: string,
  ) {
    return this.bills.get({ accountId, profileId }, billId);
  }
}
