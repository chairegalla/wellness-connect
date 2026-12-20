import { randomInt } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Platform } from '../generated/prisma/client.js';

/** Without letters and digits that are easily mistaken for another when read out on the phone. */
const REFERENCE_CHARACTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const REFERENCE_LENGTH = 8;

/** Says nothing about the patient's health: it has no free text. */
export interface NewProblemReport {
  id: string;
  topic: string;
  kind: string;
  appVersion: string;
  deviceModel: string;
  platform: Platform;
}

@Injectable()
export class ProblemReportsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The same report sent again gives the same reference. */
  async create(accountId: string, report: NewProblemReport): Promise<{ reference: string }> {
    await this.prisma.problemReport.createMany({
      data: { ...report, accountId, reference: newReference() },
      skipDuplicates: true,
    });
    const saved = await this.prisma.problemReport.findFirst({
      where: { id: report.id, accountId },
      select: { reference: true },
    });
    // The ID belongs to someone else's report, or the reference was taken: both next to impossible.
    if (!saved) throw new ConflictException();
    return saved;
  }
}

function newReference(): string {
  return Array.from({ length: REFERENCE_LENGTH }, () =>
    REFERENCE_CHARACTERS.charAt(randomInt(REFERENCE_CHARACTERS.length)),
  ).join('');
}
