import { Module } from '@nestjs/common';
import { HealthModule } from './health/health.module.js';
import { IntegrationsModule } from './integrations/integrations.module.js';

@Module({
  imports: [IntegrationsModule.forRoot(), HealthModule],
})
export class AppModule {}
