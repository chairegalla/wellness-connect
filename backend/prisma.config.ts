import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Prisma does not read .env by itself. Deployed environments set real environment variables.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Left empty when unset, so `prisma generate` works without a database (for example in CI).
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
