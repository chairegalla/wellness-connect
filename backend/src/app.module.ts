import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { IntegrationsModule } from './integrations/integrations.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { LoggingModule } from './logging/logging.module.js';
import { TelemetryModule } from './telemetry/telemetry.module.js';

@Module({
  imports: [
    TelemetryModule,
    LoggingModule.forRoot(),
    DatabaseModule,
    AuditModule,
    JobsModule,
    IntegrationsModule.forRoot(),
    HealthModule,
  ],
})
export class AppModule {}
