import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { requireEnv } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';

/** The database client. It connects on first use and disconnects on shutdown. */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: requireEnv('DATABASE_URL') }),
      // Prisma's longer formats repeat the query's values, which may be personal data.
      errorFormat: 'minimal',
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
