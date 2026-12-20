import { Controller, Delete, Get, HttpCode, HttpStatus, Param } from '@nestjs/common';
import { uuidPipe } from '../config/uuid.pipe.js';
import { CurrentUser } from './auth.guard.js';
import { DevicesService } from './devices.service.js';
import { FromRequest, type RequestInfo } from './request-info.js';
import type { SignedIn } from './session.service.js';

@Controller('account/devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get()
  async list(@CurrentUser() user: SignedIn) {
    return { devices: await this.devices.list(user) };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  signOut(
    @CurrentUser() user: SignedIn,
    @Param('id', uuidPipe) id: string,
    @FromRequest() info: RequestInfo,
  ): Promise<void> {
    return this.devices.signOut(user.accountId, id, info);
  }
}
