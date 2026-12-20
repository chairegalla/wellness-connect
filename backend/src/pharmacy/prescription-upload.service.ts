import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { DAY_MS } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import type { Viewer } from '../records/record-access.service.js';
import type { Upload } from '../uploads/upload.js';

/** Photos and scans of prescriptions from outside the hospital, for the pharmacist to check. */
@Injectable()
export class PrescriptionUploadService {
  private readonly logger = new Logger(PrescriptionUploadService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: FileStorage,
  ) {}

  /** The phone chooses the ID, so an upload whose answer was lost can be sent again. */
  async add(
    { accountId, profileId, info }: Viewer,
    id: string,
    { data, contentType, extension }: Upload,
  ): Promise<{ id: string }> {
    const known = await this.prisma.prescriptionUpload.findUnique({ where: { id } });
    if (!known) {
      const fileKey = `prescriptions/${randomUUID()}`;
      const fileName = `prescription.${extension}`;
      await this.storage.save(fileKey, { fileName, contentType, data });
      let count = 0;
      try {
        count = await this.prisma.$transaction(async (tx) => {
          const created = await tx.prescriptionUpload.createMany({
            data: [{ id, profileId, fileKey }],
            skipDuplicates: true,
          });
          if (created.count > 0) {
            await this.audit.record(
              {
                actor: { type: 'ACCOUNT', id: accountId },
                action: 'prescription_upload.added',
                profileId,
                entity: { type: 'prescription_upload', id },
                ...info,
              },
              tx,
            );
          }
          return created.count;
        });
      } finally {
        // It could not be saved, or another try was faster.
        if (count === 0) await this.discard(fileKey);
      }
    }
    const saved = await this.prisma.prescriptionUpload.findUnique({ where: { id, profileId } });
    if (saved) return { id };
    throw apiError(HttpStatus.CONFLICT, 'UPLOAD_ID_USED', 'Choose a new ID and try again.');
  }

  /** Marks uploads as used by an order, which keeps them. All have to be this person's. */
  async use(profileId: string, ids: string[], tx: Prisma.TransactionClient): Promise<void> {
    const { count } = await tx.prescriptionUpload.updateMany({
      where: { id: { in: ids }, profileId },
      data: { usedAt: new Date() },
    });
    if (count === ids.length) return;
    throw apiError(
      HttpStatus.CONFLICT,
      'UPLOAD_NOT_FOUND',
      'The photo of the prescription is no longer there. Please add it again.',
    );
  }

  /** Deletes what no order has used within a day. Safe to repeat. */
  async deleteUnused(): Promise<void> {
    const before = new Date(Date.now() - DAY_MS);
    const unused = { usedAt: null, createdAt: { lt: before } };
    const uploads = await this.prisma.prescriptionUpload.findMany({ where: unused });
    for (const { id, fileKey } of uploads) {
      await this.prisma.$transaction(async (tx) => {
        // An order may be using it at this very moment.
        const { count } = await tx.prescriptionUpload.deleteMany({ where: { id, ...unused } });
        // If this fails, the row stays for the next run to find.
        if (count > 0) await this.storage.delete(fileKey);
      });
    }
  }

  private async discard(fileKey: string): Promise<void> {
    await this.storage.delete(fileKey).catch((error: unknown) => {
      this.logger.error({ err: error, fileKey }, 'A prescription was not deleted');
    });
  }
}
