import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { SignedIn } from '../auth/session.service.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { InboxService, PUSH_CATEGORIES, type InboxPage } from './inbox.service.js';

const readSchema = z.union([z.strictObject({ id: z.uuid() }), z.strictObject({ upTo: z.uuid() })]);
const preferencesSchema = z.partialRecord(z.enum(PUSH_CATEGORIES), z.boolean());

/** The inbox belongs to the account, whichever family member is shown. */
@Controller()
export class NotificationsController {
  constructor(private readonly inbox: InboxService) {}

  @Get('notifications')
  page(
    @CurrentUser() { accountId }: SignedIn,
    @Query('before') before?: string,
  ): Promise<InboxPage> {
    // Anything else than an ID of ours shows the first page.
    return this.inbox.page(accountId, z.uuid().safeParse(before).data);
  }

  @Post('notifications/read')
  @HttpCode(HttpStatus.OK)
  async markRead(
    @CurrentUser() { accountId }: SignedIn,
    @Body(new ZodBodyPipe(readSchema)) body: z.infer<typeof readSchema>,
  ) {
    return { unreadCount: await this.inbox.markRead(accountId, body) };
  }

  @Get('notification-preferences')
  preferences(@CurrentUser() { accountId }: SignedIn) {
    return this.inbox.preferences(accountId);
  }

  @Patch('notification-preferences')
  setPreferences(
    @CurrentUser() { accountId }: SignedIn,
    @Body(new ZodBodyPipe(preferencesSchema)) body: z.infer<typeof preferencesSchema>,
  ) {
    return this.inbox.setPreferences(accountId, body);
  }
}
