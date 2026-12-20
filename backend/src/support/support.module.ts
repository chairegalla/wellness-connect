import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ProblemReportsService } from './problem-reports.service.js';
import { SupportController } from './support.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [SupportController],
  providers: [ProblemReportsService],
})
export class SupportModule {}
