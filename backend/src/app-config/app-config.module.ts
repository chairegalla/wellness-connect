import { Global, Module } from '@nestjs/common';
import { AppConfigController } from './app-config.controller.js';
import { AppConfigService } from './app-config.service.js';
import { OpenScheduleService } from './open-schedule.service.js';

/** Global, because what is turned off matters everywhere. */
@Global()
@Module({
  controllers: [AppConfigController],
  providers: [AppConfigService, OpenScheduleService],
  exports: [AppConfigService, OpenScheduleService],
})
export class AppConfigModule {}
