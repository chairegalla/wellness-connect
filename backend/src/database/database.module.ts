import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { SyncPositionService } from './sync-position.service.js';

@Global()
@Module({
  providers: [PrismaService, SyncPositionService],
  exports: [PrismaService, SyncPositionService],
})
export class DatabaseModule {}
