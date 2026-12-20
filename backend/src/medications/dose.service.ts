import { Injectable } from '@nestjs/common';
import { DAY_MS, startOfIndianDay } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { DoseStatus, Medication, Prisma } from '../generated/prisma/client.js';
import { mergeDoses, type Dose } from './dose-merge.js';

const MINUTE_MS = 60_000;
/** How many days, with today, the app shows. */
const HISTORY_DAYS = 30;
/** Room for someone who takes tomorrow's dose today. Beyond that, the phone's clock is wrong. */
const MAX_AHEAD_MS = DAY_MS;

export interface DoseView {
  medicationId: string;
  scheduledAt: string;
  status: 'taken' | 'skipped' | 'missed';
  recordedAt: string;
}

export interface DoseSync {
  /** How the doses now stand, which can differ from what was sent. */
  doses: DoseView[];
  /** Never saved, however often they are sent. */
  rejected: {
    medicationId: string;
    scheduledAt: string;
    reason: 'medication-not-found' | 'too-far-ahead';
  }[];
}

/** Which doses were taken, skipped or missed. Phones send them once they are online. */
@Injectable()
export class DoseService {
  constructor(private readonly prisma: PrismaService) {}

  /** The last 30 days of the medicines on the list, from every linked account. */
  async list(profileId: string): Promise<DoseView[]> {
    const from = new Date(startOfIndianDay(Date.now()) - (HISTORY_DAYS - 1) * DAY_MS);
    const doses = await this.prisma.doseLog.findMany({
      where: { medication: { profileId, removedAt: null }, scheduledAt: { gte: from } },
      orderBy: [{ scheduledAt: 'asc' }, { medicationId: 'asc' }],
    });
    return doses.map(view);
  }

  /** Safe to repeat. See `winner` for two phones that say different things about a dose. */
  async sync(profileId: string, sent: DoseView[]): Promise<DoseSync> {
    const now = Date.now();
    const rejected: DoseSync['rejected'] = [];
    const doses = await this.prisma.$transaction(
      async (tx) => {
        // A medicine that was removed still counts: the phone may have been offline before that.
        const medications = await this.lock(
          profileId,
          sent.map(({ medicationId }) => medicationId),
          tx,
        );
        const accepted: Dose[] = [];
        for (const { medicationId, scheduledAt, status, recordedAt } of sent) {
          const time = Date.parse(scheduledAt);
          const isKnown = medications.has(medicationId);
          if (!isKnown || time > now + MAX_AHEAD_MS) {
            const reason = isKnown ? 'too-far-ahead' : 'medication-not-found';
            rejected.push({ medicationId, scheduledAt, reason });
            continue;
          }
          accepted.push({
            medicationId,
            // To the minute, as reminders are: otherwise two phones would log two doses.
            scheduledAt: new Date(Math.floor(time / MINUTE_MS) * MINUTE_MS),
            status: status.toUpperCase() as DoseStatus,
            recordedAt: new Date(Math.min(Date.parse(recordedAt), now)),
          });
        }
        return this.save(medications, accepted, tx);
      },
      { timeout: 20_000 },
    );
    return { doses: doses.map(view), rejected };
  }

  /** Two phones that send doses of the same medicine take turns. */
  private async lock(
    profileId: string,
    ids: string[],
    tx: Prisma.TransactionClient,
  ): Promise<Map<string, Medication>> {
    const unique = [...new Set(ids)];
    await tx.$queryRaw`
      SELECT "id" FROM "medications"
      WHERE "id" = ANY(${unique}::uuid[]) AND "profile_id" = ${profileId}::uuid
      ORDER BY "id" FOR UPDATE`;
    const medications = await tx.medication.findMany({ where: { id: { in: unique }, profileId } });
    return new Map(medications.map((medication) => [medication.id, medication]));
  }

  private async save(
    medications: Map<string, Medication>,
    doses: Dose[],
    tx: Prisma.TransactionClient,
  ): Promise<Dose[]> {
    const saved = await tx.doseLog.findMany({
      where: {
        medicationId: { in: [...medications.keys()] },
        scheduledAt: { in: doses.map(({ scheduledAt }) => scheduledAt) },
      },
      select: { medicationId: true, scheduledAt: true, status: true, recordedAt: true },
    });
    const { current, toCreate, toUpdate, newlyTaken } = mergeDoses(saved, doses);
    await tx.doseLog.createMany({ data: toCreate });
    for (const { medicationId, scheduledAt, status, recordedAt } of toUpdate) {
      await tx.doseLog.update({
        where: { medicationId_scheduledAt: { medicationId, scheduledAt } },
        data: { status, recordedAt },
      });
    }
    for (const medication of medications.values()) {
      const { id, unitsPerDose, unitsRemaining, unitsCountedAt } = medication;
      if (!unitsPerDose || !unitsRemaining || !unitsCountedAt) continue;
      // A dose from before the patient counted is already missing from what they counted.
      const taken = newlyTaken.filter(
        (dose) => dose.medicationId === id && dose.recordedAt > unitsCountedAt,
      );
      if (taken.length === 0) continue;
      const left = unitsRemaining.minus(unitsPerDose.times(taken.length));
      await tx.medication.update({
        where: { id },
        data: { unitsRemaining: left.isNegative() ? 0 : left },
      });
    }
    return current;
  }
}

function view({ medicationId, scheduledAt, status, recordedAt }: Dose): DoseView {
  return {
    medicationId,
    scheduledAt: scheduledAt.toISOString(),
    status: status.toLowerCase() as DoseView['status'],
    recordedAt: recordedAt.toISOString(),
  };
}
