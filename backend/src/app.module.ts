import { Module } from '@nestjs/common';
import { AppConfigModule } from './app-config/app-config.module.js';
import { AppointmentsModule } from './appointments/appointments.module.js';
import { AuditArchiveModule } from './audit-archive/audit-archive.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BranchesModule } from './branches/branches.module.js';
import { DatabaseModule } from './database/database.module.js';
import { DoctorsModule } from './doctors/doctors.module.js';
import { FamilyModule } from './family/family.module.js';
import { HealthModule } from './health/health.module.js';
import { InsuranceModule } from './insurance/insurance.module.js';
import { IntegrationsModule } from './integrations/integrations.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { CheckoutModule } from './payments/checkout.module.js';
import { LoggingModule } from './logging/logging.module.js';
import { MedicationsModule } from './medications/medications.module.js';
import { PharmacyModule } from './pharmacy/pharmacy.module.js';
import { PrivacyModule } from './privacy/privacy.module.js';
import { ProfileModule } from './profile/profile.module.js';
import { RecordsModule } from './records/records.module.js';
import { RedisModule } from './redis/redis.module.js';
import { RetentionModule } from './retention/retention.module.js';
import { SupportModule } from './support/support.module.js';
import { TelemetryModule } from './telemetry/telemetry.module.js';
import { VideoModule } from './video/video.module.js';

@Module({
  imports: [
    TelemetryModule,
    LoggingModule.forRoot(),
    DatabaseModule,
    RedisModule,
    AuditModule,
    JobsModule,
    IntegrationsModule.forRoot(),
    AppConfigModule,
    HealthModule,
    AuthModule,
    ProfileModule,
    FamilyModule,
    PrivacyModule,
    BranchesModule,
    DoctorsModule,
    AppointmentsModule,
    CheckoutModule,
    RecordsModule,
    MedicationsModule,
    InsuranceModule,
    PharmacyModule,
    VideoModule,
    SupportModule,
    RetentionModule,
    AuditArchiveModule,
  ],
})
export class AppModule {}
