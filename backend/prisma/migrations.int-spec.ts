import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PrismaPg } from '@prisma/adapter-pg';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { rollBackLastMigration } from './migrate-down.js';

const MIGRATIONS = new URL('./migrations/', import.meta.url);
const PRISMA_CLI = createRequire(import.meta.url).resolve('prisma/build/index.js');
const DAY = 24 * 60 * 60_000;

let container: StartedPostgreSqlContainer;
let url: string;

/** Runs the Prisma CLI against the container. Throws if it exits with an error. */
function prisma(...args: string[]): string {
  return execFileSync(process.execPath, [PRISMA_CLI, ...args], {
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

async function query<T extends object>(sql: string): Promise<T[]> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<T>(sql)).rows;
  } finally {
    await client.end();
  }
}

/** Every table, type and function in the public schema, apart from Prisma's own history table. */
async function schemaObjects(): Promise<string[]> {
  const rows = await query<{ name: string }>(`
    SELECT 'table ' || tablename AS name FROM pg_tables
      WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
    UNION ALL SELECT 'type ' || typname FROM pg_type
      WHERE typnamespace = 'public'::regnamespace AND typtype = 'e'
    UNION ALL SELECT 'function ' || proname FROM pg_proc
      WHERE pronamespace = 'public'::regnamespace
    UNION ALL SELECT 'sequence ' || sequencename FROM pg_sequences WHERE schemaname = 'public'
    ORDER BY name`);
  return rows.map((row) => row.name);
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine').start();
  url = container.getConnectionUri();
}, 180_000);

afterAll(async () => {
  await container?.stop();
});

describe('migrations', () => {
  const names = readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  it('has a down.sql for every migration', () => {
    for (const name of names) {
      expect(existsSync(new URL(`${name}/down.sql`, MIGRATIONS)), name).toBe(true);
    }
  });

  it('runs up, down to an empty database, and up again', async () => {
    prisma('migrate', 'deploy');
    const before = await schemaObjects();
    expect(before).toContain('table accounts');
    expect(before).toContain('table audit_log');

    for (const name of [...names].reverse()) {
      await expect(rollBackLastMigration(url)).resolves.toBe(name);
    }
    await expect(schemaObjects()).resolves.toEqual([]);
    await expect(rollBackLastMigration(url)).resolves.toBeNull();

    prisma('migrate', 'deploy');
    await expect(schemaObjects()).resolves.toEqual(before);
  }, 60_000);

  it('matches schema.prisma', () => {
    // --exit-code makes the command fail if the database and the schema differ.
    const args = ['--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code'];
    expect(prisma('migrate', 'diff', ...args)).toContain('No difference detected');
  }, 60_000);
});

describe('database rules', () => {
  let db: PrismaClient;
  let counter = 0;

  beforeAll(() => {
    prisma('migrate', 'deploy');
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  }, 60_000);

  afterAll(async () => {
    await db?.$disconnect();
  });

  function next(): number {
    counter += 1;
    return counter;
  }

  function createAccount(mobile = `+9190000${String(next()).padStart(5, '0')}`) {
    return db.account.create({ data: { mobile } });
  }

  function createProfile() {
    return db.profile.create({
      data: {
        hisPatientId: `MRN-${next()}`,
        fullName: 'Test Patient',
        dateOfBirth: new Date('1990-01-01'),
        gender: 'FEMALE',
        allergies: ['Penicillin'],
      },
    });
  }

  function createPayment(accountId: string, targetId: string, amountPaise = 50_000) {
    return db.paymentAttempt.create({
      data: {
        accountId,
        branchId: 'BR-AMP',
        purpose: 'BILL',
        targetId,
        amountPaise,
        idempotencyKey: `key-${next()}`,
      },
    });
  }

  it('allows one active account per mobile number, and registering again after deletion', async () => {
    const mobile = '+919111111111';
    const first = await createAccount(mobile);
    await expect(createAccount(mobile)).rejects.toMatchObject({ code: 'P2002' });

    await db.account.update({ where: { id: first.id }, data: { status: 'DISABLED' } });
    await expect(createAccount(mobile)).resolves.toMatchObject({ mobile, status: 'ACTIVE' });
  });

  it('links a child to both parents, but to each parent only once at a time', async () => {
    const [mother, father, child] = [
      await createAccount(),
      await createAccount(),
      await createProfile(),
    ];
    const link = (accountId: string) =>
      db.profileLink.create({ data: { accountId, profileId: child.id, relationship: 'CHILD' } });

    const first = await link(mother.id);
    await link(father.id);
    await expect(link(mother.id)).rejects.toMatchObject({ code: 'P2002' });

    await db.profileLink.update({
      where: { id: first.id },
      data: { endedAt: new Date(), endReason: 'REMOVED_BY_HOLDER' },
    });
    await expect(link(mother.id)).resolves.toBeDefined();
  });

  it('lets only one account own a profile, and gives an account one own profile', async () => {
    const [owner, other] = [await createAccount(), await createAccount()];
    const [own, second] = [await createProfile(), await createProfile()];
    const linkSelf = (accountId: string, profileId: string) =>
      db.profileLink.create({ data: { accountId, profileId, relationship: 'SELF' } });

    await linkSelf(owner.id, own.id);
    await expect(linkSelf(other.id, own.id)).rejects.toMatchObject({ code: 'P2002' });
    await expect(linkSelf(owner.id, second.id)).rejects.toMatchObject({ code: 'P2002' });
  });

  it('refuses a second payment for a bill while one is pending', async () => {
    const account = await createAccount();
    const first = await createPayment(account.id, 'BILL-1');
    await expect(createPayment(account.id, 'BILL-1')).rejects.toMatchObject({ code: 'P2002' });

    await db.paymentAttempt.update({
      where: { id: first.id },
      data: { status: 'PAID', paidAt: new Date(), gatewayPaymentId: 'pay_1' },
    });
    // A part payment is settled, so the rest of the bill can be paid.
    await expect(createPayment(account.id, 'BILL-1')).resolves.toMatchObject({ status: 'PENDING' });
  });

  it('refuses an empty pack count, and a second substitute for the same item', async () => {
    const { id: profileId } = await createProfile();
    const item = {
      position: 0,
      name: 'Salbutamol Inhaler',
      genericName: 'Salbutamol',
      form: 'inhaler',
      strength: '100 mcg/dose',
      packSize: '200 doses',
      unitPricePaise: 16_500,
      prescriptionRequired: true,
    };
    const createOrder = (quantity: number) =>
      db.pharmacyOrder.create({
        data: {
          id: randomUUID(),
          profileId,
          branchId: 'BR-AMP',
          fulfilment: 'PICKUP',
          items: { create: { ...item, medicineId: 'MED-1', quantity } },
        },
      });
    await expect(createOrder(0)).rejects.toThrow(/amount_check/);

    const { id: orderId } = await createOrder(1);
    const propose = () =>
      db.pharmacySubstitution.create({
        data: {
          orderId,
          itemMedicineId: 'MED-1',
          hisId: `SUB-${next()}`,
          medicineId: 'MED-2',
          name: 'Another inhaler',
          packSize: '200 doses',
          unitPricePaise: 19_500,
          answerBy: new Date(),
        },
      });
    const { id } = await propose();
    await expect(propose()).rejects.toMatchObject({ code: 'P2002' });
    await db.pharmacySubstitution.update({ where: { id }, data: { status: 'WITHDRAWN' } });
    await expect(propose()).resolves.toMatchObject({ status: 'PROPOSED' });
  });

  it('refuses zero amounts, and PAID without a gateway payment', async () => {
    const account = await createAccount();
    await expect(createPayment(account.id, 'BILL-2', 0)).rejects.toThrow(/amount_check/);

    const payment = await createPayment(account.id, 'BILL-2');
    await expect(
      db.paymentAttempt.update({ where: { id: payment.id }, data: { status: 'PAID' } }),
    ).rejects.toThrow(/paid_check/);
  });

  it('keeps an account that has payments, and erases its personal data instead', async () => {
    const account = await createAccount();
    await createPayment(account.id, 'BILL-3');

    await expect(db.account.delete({ where: { id: account.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
    await expect(
      db.account.update({
        where: { id: account.id },
        data: { status: 'ERASED', mobile: null, erasedAt: new Date() },
      }),
    ).resolves.toMatchObject({ mobile: null });
  });

  it('logs each scheduled dose once', async () => {
    const profile = await createProfile();
    const medication = await db.medication.create({
      data: {
        profileId: profile.id,
        name: 'Metformin 500 mg',
        dosage: '1 tablet',
        frequency: 'Twice a day',
        doseTimes: ['08:00', '20:00'],
        startDate: new Date('2026-12-18'),
        source: 'MANUAL',
      },
    });
    const dose = {
      medicationId: medication.id,
      scheduledAt: new Date('2026-12-18T08:00:00+05:30'),
      status: 'TAKEN' as const,
    };

    await db.doseLog.create({ data: dose });
    await expect(db.doseLog.create({ data: dose })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('keeps one consent for each video consultation, and no prescription without identity', async () => {
    const account = await createAccount();
    const consent = {
      accountId: account.id,
      type: 'TELEMEDICINE' as const,
      textVersion: '1.0',
      referenceId: 'AP-1',
    };
    const { id } = await db.consent.create({ data: consent });
    await expect(db.consent.create({ data: consent })).rejects.toMatchObject({ code: 'P2002' });
    await expect(
      db.consent.create({ data: { ...consent, referenceId: 'AP-2' } }),
    ).resolves.toBeDefined();
    await db.consent.update({ where: { id }, data: { withdrawnAt: new Date() } });
    await expect(db.consent.create({ data: consent })).resolves.toBeDefined();

    const { id: profileId } = await createProfile();
    const visit = {
      appointmentId: 'AP-1',
      startsAt: new Date(),
      profileId,
      prescriptionId: 'RX-1',
    };
    await expect(db.videoVisit.create({ data: visit })).rejects.toThrow(/prescription_check/);
    const confirmed = { ...visit, identityConfirmedAt: new Date() };
    await expect(db.videoVisit.create({ data: confirmed })).resolves.toBeDefined();
  });

  it('does not let account security messages be turned off', async () => {
    const account = await createAccount();
    const turnOff = (category: 'PROMOTIONS' | 'ACCOUNT_SECURITY') =>
      db.notificationPreference.create({
        data: { accountId: account.id, category, pushEnabled: false },
      });

    await expect(turnOff('PROMOTIONS')).resolves.toBeDefined();
    await expect(turnOff('ACCOUNT_SECURITY')).rejects.toThrow(/security_check/);
  });

  it('deletes refresh tokens along with their session', async () => {
    const account = await createAccount();
    const expiresAt = new Date(Date.now() + 30 * DAY);
    const session = await db.session.create({
      data: {
        accountId: account.id,
        deviceId: 'device-1',
        deviceModel: 'Pixel 9',
        platform: 'ANDROID',
        expiresAt,
        refreshTokens: { create: { tokenHash: 'a'.repeat(64), expiresAt } },
      },
    });

    await db.session.delete({ where: { id: session.id } });
    await expect(db.refreshToken.count({ where: { sessionId: session.id } })).resolves.toBe(0);
  });

  it('only ever adds to the audit log', async () => {
    const entry = await db.auditLog.create({
      data: { actorType: 'SYSTEM', actorId: 'test', action: 'test.created' },
    });

    await expect(
      db.auditLog.update({ where: { id: entry.id }, data: { action: 'changed' } }),
    ).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: entry.id } })).rejects.toThrow(/append-only/);
    await expect(query('TRUNCATE audit_log')).rejects.toThrow(/append-only/);
    await expect(db.auditLog.count()).resolves.toBe(1);
  });
});
