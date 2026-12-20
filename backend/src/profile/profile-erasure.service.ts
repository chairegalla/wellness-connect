import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';

/** Deletes profiles with everything that belongs to them. */
@Injectable()
export class ProfileErasureService {
  constructor(private readonly storage: FileStorage) {}

  /**
   * Nobody can be linked to these profiles from now until the transaction ends. Check only after
   * this whether a profile is still used.
   */
  async lock(profileIds: string[], tx: Prisma.TransactionClient): Promise<void> {
    await tx.$queryRaw`
      SELECT "id" FROM "profiles" WHERE "id" = ANY(${profileIds}::uuid[]) ORDER BY "id" FOR UPDATE`;
  }

  /** Returns how many there were. */
  async erase(profiles: Prisma.ProfileWhereInput, tx: Prisma.TransactionClient): Promise<number> {
    // The files go first: if that fails, the rows are still there for the next try to find them.
    const policies = await tx.insurancePolicy.findMany({ where: { profile: profiles } });
    for (const { cardFrontKey, cardBackKey } of policies) {
      await this.storage.delete(cardFrontKey);
      await this.storage.delete(cardBackKey);
    }
    const uploads = await tx.prescriptionUpload.findMany({ where: { profile: profiles } });
    for (const { fileKey } of uploads) await this.storage.delete(fileKey);
    // Deletes their medicines, dose logs, insurance policies, pharmacy orders, video visits,
    // consents and notifications too. Payments stay, without the person.
    return (await tx.profile.deleteMany({ where: profiles })).count;
  }
}
