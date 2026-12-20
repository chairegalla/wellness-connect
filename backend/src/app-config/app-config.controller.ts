import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import { AppConfigService, type AppConfig } from './app-config.service.js';

@Controller('app-config')
export class AppConfigController {
  constructor(private readonly config: AppConfigService) {}

  /** Public: the app asks before anyone signs in. */
  @Public()
  @Get()
  get(): AppConfig {
    return this.config.get();
  }
}
