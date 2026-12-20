import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { RecordsModule } from '../records/records.module.js';
import { AllergyCheckService } from './allergy-check.service.js';
import { DoseService } from './dose.service.js';
import { MedicationsController } from './medications.controller.js';
import { MedicationsService } from './medications.service.js';
import { PrescriptionImportService } from './prescription-import.service.js';

@Module({
  imports: [AuthModule, RecordsModule],
  controllers: [MedicationsController],
  providers: [MedicationsService, PrescriptionImportService, AllergyCheckService, DoseService],
})
export class MedicationsModule {}
