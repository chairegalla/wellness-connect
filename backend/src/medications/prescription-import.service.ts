import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../config/api-error.js';
import { DAY_MS, indianDate } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import {
  RecordsPort,
  type DayPart,
  type Prescription,
} from '../integrations/ports/records.port.js';
import { RecordAccessService, type Viewer } from '../records/record-access.service.js';
import { AllergyCheckService } from './allergy-check.service.js';
import { MedicationsService, medicationView, type MedicationView } from './medications.service.js';

/** When to remind, until the patient chooses other times. */
const DEFAULT_TIMES: Record<DayPart, string> = {
  morning: '08:00',
  afternoon: '13:00',
  evening: '18:00',
  night: '21:00',
};

export interface PrescriptionImport {
  /** The prescription's medicines that are now on the list, also if they were there before. */
  medications: MedicationView[];
  /** The names of those that were left out, because their course is over. */
  ended: string[];
}

/** "Add to my medicines" on a prescription. */
@Injectable()
export class PrescriptionImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly records: RecordsPort,
    private readonly access: RecordAccessService,
    private readonly allergies: AllergyCheckService,
    private readonly medications: MedicationsService,
  ) {}

  /** Safe to repeat: each medicine of a prescription is on the list at most once. */
  async add(
    viewer: Viewer,
    prescriptionId: string,
    confirmAllergyMatch: boolean,
  ): Promise<PrescriptionImport> {
    const { profileId } = viewer;
    const prescription = await this.access.requireOwn(
      viewer,
      this.records.getPrescription(prescriptionId),
    );
    const today = indianDate(Date.now());
    const items = withDates(prescription);
    const running = items.filter(({ endDate }) => !endDate || endDate >= today);
    if (running.length === 0) {
      throw apiError(
        HttpStatus.CONFLICT,
        'PRESCRIPTION_ENDED',
        'The medicines on this prescription are for a time that is over.',
      );
    }

    const onList = { profileId, prescriptionId, removedAt: null };
    const known = await this.prisma.medication.findMany({ where: onList });
    const missing = running.filter(
      ({ itemId }) => !known.some(({ prescriptionItemId }) => prescriptionItemId === itemId),
    );
    const matched = await this.allergies.review(profileId, missing, confirmAllergyMatch);

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      for (const item of missing) {
        const id = randomUUID();
        const { count } = await tx.medication.createMany({
          data: [
            {
              id,
              profileId,
              name: item.name,
              dosage: item.dose,
              frequency: item.frequency,
              doseTimes: item.timing.map((part) => DEFAULT_TIMES[part]).sort(),
              instructions: item.instructions,
              startDate: new Date(item.startDate),
              endDate: item.endDate && new Date(item.endDate),
              source: 'PRESCRIPTION',
              prescriptionId,
              prescriptionItemId: item.itemId,
              allergyWarningAcceptedAt: matched.has(item) ? now : null,
            },
          ],
          // Another tap was faster.
          skipDuplicates: true,
        });
        if (count > 0) await this.medications.record(viewer, 'medication.added', id, tx);
      }
    });
    const saved = await this.prisma.medication.findMany({
      where: onList,
      orderBy: [{ createdAt: 'asc' }, { prescriptionItemId: 'asc' }],
    });
    return {
      medications: saved.map(medicationView),
      ended: items.filter((item) => !running.includes(item)).map(({ name }) => name),
    };
  }
}

/** A course starts on the day the prescription was issued, whenever the patient adds it. */
function withDates({ issuedAt, items }: Prescription) {
  const start = Date.parse(issuedAt);
  return items.map((item) => ({
    ...item,
    name: item.medicineName,
    startDate: indianDate(start),
    endDate: item.durationDays ? indianDate(start + (item.durationDays - 1) * DAY_MS) : null,
  }));
}
