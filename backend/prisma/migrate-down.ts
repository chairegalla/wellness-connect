// Rolls back the most recent migration. Prisma Migrate only goes forward, so every migration folder
// also holds a hand-checked down.sql, which this runs. It deletes the data in the dropped tables.
//
// Usage: npm run db:down            (local databases only)
//        npm run db:down -- --force (any other database)
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Returns the name of the migration that was rolled back, or null if none were applied. */
export async function rollBackLastMigration(databaseUrl: string): Promise<string | null> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query<{ migration_name: string }>(
      `SELECT migration_name FROM _prisma_migrations
       WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
       ORDER BY migration_name DESC LIMIT 1`,
    );
    const name = rows[0]?.migration_name;
    if (!name) return null;

    const sql = readFileSync(new URL(`./migrations/${name}/down.sql`, import.meta.url), 'utf8');
    // PostgreSQL schema changes are transactional: a failure leaves the database as it was.
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('DELETE FROM _prisma_migrations WHERE migration_name = $1', [name]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    return name;
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const { hostname } = new URL(url);
  if (!LOCAL_HOSTS.includes(hostname) && !process.argv.includes('--force')) {
    throw new Error(`${hostname} is not a local database. Rolling back deletes data; add --force.`);
  }
  const name = await rollBackLastMigration(url);
  console.log(name ? `Rolled back ${name}` : 'No migrations to roll back');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
