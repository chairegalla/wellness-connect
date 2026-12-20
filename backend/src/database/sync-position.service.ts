import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** Covers clocks that differ a little, and changes that the hospital system shows late. */
const OVERLAP_MS = 10 * 60_000;

/** How far each feed of changes from the hospital system has been handled. */
@Injectable()
export class SyncPositionService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Calls `handle` for what changed since last time, and remembers the new position only if it
   * succeeds. Because of the overlap `handle` sees most changes more than once. The first time it
   * starts from now: what happened before the app was there is not news.
   */
  async advance(name: string, handle: (since: Date) => Promise<void>): Promise<void> {
    const startedAt = new Date();
    // Two runs at the same moment may both find that there is no position yet.
    await this.prisma.syncPosition.createMany({
      data: [{ name, syncedAt: startedAt }],
      skipDuplicates: true,
    });
    const { syncedAt } = await this.prisma.syncPosition.findUniqueOrThrow({ where: { name } });
    await handle(new Date(syncedAt.getTime() - OVERLAP_MS));
    // Never back: another run may have finished in the meantime.
    await this.prisma.syncPosition.updateMany({
      where: { name, syncedAt: { lt: startedAt } },
      data: { syncedAt: startedAt },
    });
  }
}
