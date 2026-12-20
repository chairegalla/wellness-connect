import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { indianDate } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Medication, Prisma } from '../generated/prisma/client.js';
import type { Viewer } from '../records/record-access.service.js';
import { AllergyCheckService } from './allergy-check.service.js';

/** What the patient can fill in. Dates are ISO dates. */
export interface MedicationFields {
  name: string;
  dosage: string;
  frequency: string;
  doseTimes: string[];
  instructions?: string | null;
  startDate: string;
  endDate?: string | null;
  unitsPerDose?: number | null;
  unitsRemaining?: number | null;
}

export interface MedicationView extends Required<MedicationFields> {
  id: string;
  status: 'upcoming' | 'active' | 'ended';
  source: 'prescription' | 'manual';
  prescriptionId: string | null;
  /** The patient saved it although it matches an allergy. */
  allergyConfirmed: boolean;
}

/** The medicines a person takes. Every account linked to the person sees and changes the same list. */
@Injectable()
export class MedicationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly allergies: AllergyCheckService,
  ) {}

  async list(profileId: string): Promise<MedicationView[]> {
    const medications = await this.prisma.medication.findMany({
      where: { profileId, removedAt: null },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return medications.map(medicationView);
  }

  /** The phone chooses the ID, so a request whose answer was lost can be sent again. */
  async add(
    viewer: Viewer,
    { id, confirmAllergyMatch, ...fields }: MedicationFields & NewMedicationOptions,
  ): Promise<MedicationView> {
    const { profileId } = viewer;
    const medicine = { name: fields.name, ingredients: [] };
    const matched = await this.allergies.review(profileId, [medicine], confirmAllergyMatch);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.medication.createMany({
        data: [
          {
            ...toColumns(fields, now),
            id,
            profileId,
            source: 'MANUAL',
            allergyWarningAcceptedAt: matched.size > 0 ? now : null,
          },
        ],
        skipDuplicates: true,
      });
      if (count > 0) await this.record(viewer, 'medication.added', id, tx);
    });
    const saved = await this.prisma.medication.findFirst({
      where: { id, profileId, removedAt: null },
    });
    if (!saved) {
      throw apiError(HttpStatus.CONFLICT, 'MEDICATION_ID_USED', 'Choose a new ID and try again.');
    }
    return medicationView(saved);
  }

  /** Fields that are left out stay as they are. */
  async update(
    viewer: Viewer,
    id: string,
    {
      confirmAllergyMatch,
      ...fields
    }: Partial<MedicationFields> & { confirmAllergyMatch: boolean },
  ): Promise<MedicationView> {
    const { profileId } = viewer;
    const where = { id, profileId, removedAt: null };
    const before = await this.prisma.medication.findFirst({ where });
    if (!before) throw notFound();
    const { name } = fields;
    const isRenamed = name !== undefined && name !== before.name;
    const matched = isRenamed
      ? await this.allergies.review(profileId, [{ name, ingredients: [] }], confirmAllergyMatch)
      : undefined;

    const now = new Date();
    const saved = await this.prisma.$transaction(async (tx) => {
      // The two dates may come from two phones at the same moment, and have to fit together.
      await tx.$queryRaw`SELECT "id" FROM "medications" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const current = await tx.medication.findFirst({ where });
      if (!current) throw notFound();
      const { startDate, endDate } = { ...medicationView(current), ...withoutUndefined(fields) };
      if (endDate && endDate < startDate) throw endsTooEarly();
      const updated = await tx.medication.update({
        where: { id },
        data: {
          ...toColumns(fields, now),
          ...(matched && { allergyWarningAcceptedAt: matched.size > 0 ? now : null }),
        },
      });
      await this.record(viewer, 'medication.updated', id, tx);
      return updated;
    });
    return medicationView(saved);
  }

  /** Takes it off the list. Its doses are kept. Doing it again changes nothing. */
  async remove(viewer: Viewer, id: string): Promise<void> {
    const { profileId } = viewer;
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.medication.updateMany({
        where: { id, profileId, removedAt: null },
        data: { removedAt: new Date() },
      });
      if (count > 0) await this.record(viewer, 'medication.removed', id, tx);
      else if ((await tx.medication.count({ where: { id, profileId } })) === 0) throw notFound();
    });
  }

  /** The IDs only: what someone takes is health data. */
  async record(
    { accountId, profileId, info }: Viewer,
    action: `medication.${string}`,
    id: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.audit.record(
      {
        actor: { type: 'ACCOUNT', id: accountId },
        action,
        profileId,
        entity: { type: 'medication', id },
        ...info,
      },
      tx,
    );
  }
}

export interface NewMedicationOptions {
  id: string;
  confirmAllergyMatch: boolean;
}

export function medicationView(medication: Medication): MedicationView {
  const { id, name, dosage, frequency, doseTimes, instructions, prescriptionId } = medication;
  const startDate = isoDay(medication.startDate);
  const endDate = medication.endDate && isoDay(medication.endDate);
  const today = indianDate(Date.now());
  return {
    id,
    name,
    dosage,
    frequency,
    doseTimes,
    instructions,
    startDate,
    endDate,
    unitsPerDose: medication.unitsPerDose?.toNumber() ?? null,
    unitsRemaining: medication.unitsRemaining?.toNumber() ?? null,
    status: endDate && endDate < today ? 'ended' : startDate > today ? 'upcoming' : 'active',
    source: medication.source === 'PRESCRIPTION' ? 'prescription' : 'manual',
    prescriptionId,
    allergyConfirmed: medication.allergyWarningAcceptedAt !== null,
  };
}

/** Works for a new medicine and for a change, where fields can be missing. */
function toColumns<T extends Partial<MedicationFields>>(
  { startDate, endDate, ...rest }: T,
  now: Date,
) {
  return {
    ...rest,
    ...(startDate !== undefined && { startDate: new Date(startDate) }),
    ...(endDate !== undefined && { endDate: endDate === null ? null : new Date(endDate) }),
    ...(rest.unitsRemaining !== undefined && { unitsCountedAt: now }),
  } as Omit<T, 'startDate' | 'endDate'> & { startDate: Date; endDate?: Date | null };
}

function withoutUndefined<T extends object>(fields: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

function notFound() {
  return apiError(HttpStatus.NOT_FOUND, 'MEDICATION_NOT_FOUND', 'This medicine was not found.');
}

/** The same answer as for a new medicine, where the request itself can be checked. */
function endsTooEarly() {
  return new BadRequestException({
    code: 'INVALID_REQUEST',
    message: 'Some fields are missing or not valid.',
    fields: ['endDate'],
  });
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
