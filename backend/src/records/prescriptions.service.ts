import { Injectable } from '@nestjs/common';
import { indianDate } from '../config/india-time.js';
import type { DocumentFile, IsoDateTime } from '../integrations/ports/common.js';
import {
  RecordsPort,
  type Prescription,
  type PrescriptionItem,
} from '../integrations/ports/records.port.js';
import {
  newestFirst,
  RecordAccessService,
  type RecordOrigin,
  type Viewer,
} from './record-access.service.js';

export interface PrescriptionSummary extends RecordOrigin {
  prescriptionId: string;
  issuedAt: IsoDateTime;
  medicineNames: string[];
  /** Whether at least one medicine can be ordered again. */
  canOrder: boolean;
}

interface PrescribedMedicine extends Pick<
  PrescriptionItem,
  'itemId' | 'medicineName' | 'dose' | 'frequency' | 'refillable'
> {
  durationDays: number | null;
  instructions: string | null;
}

export interface PrescriptionDetails extends PrescriptionSummary {
  items: PrescribedMedicine[];
}

@Injectable()
export class PrescriptionsService {
  constructor(
    private readonly records: RecordsPort,
    private readonly access: RecordAccessService,
  ) {}

  async list(viewer: Viewer): Promise<PrescriptionSummary[]> {
    const found = await this.records.listPrescriptions(await this.access.patientId(viewer));
    const summaries = await this.summarize(found);
    await this.access.log(viewer, 'prescription.listed');
    return summaries.sort(newestFirst(({ issuedAt }) => issuedAt));
  }

  async get(viewer: Viewer, prescriptionId: string): Promise<PrescriptionDetails> {
    const prescription = await this.own(viewer, prescriptionId);
    const [summary] = await this.summarize([prescription]);
    await this.access.log(viewer, 'prescription.viewed', prescriptionId);
    return {
      ...summary!,
      items: prescription.items.map((item) => ({
        itemId: item.itemId,
        medicineName: item.medicineName,
        dose: item.dose,
        frequency: item.frequency,
        durationDays: item.durationDays ?? null,
        instructions: item.instructions ?? null,
        refillable: item.refillable,
      })),
    };
  }

  async download(viewer: Viewer, prescriptionId: string): Promise<DocumentFile> {
    const { issuedAt } = await this.own(viewer, prescriptionId);
    const file = await this.access.document(
      this.records.getPrescriptionPdf(prescriptionId),
      `prescription-${indianDate(Date.parse(issuedAt))}.pdf`,
    );
    await this.access.log(viewer, 'prescription.downloaded', prescriptionId);
    return file;
  }

  private own(viewer: Viewer, prescriptionId: string): Promise<Prescription> {
    return this.access.requireOwn(viewer, this.records.getPrescription(prescriptionId));
  }

  private async summarize(prescriptions: Prescription[]): Promise<PrescriptionSummary[]> {
    const originOf = await this.access.origins(prescriptions);
    return prescriptions.map((prescription) => ({
      prescriptionId: prescription.prescriptionId,
      issuedAt: prescription.issuedAt,
      medicineNames: prescription.items.map(({ medicineName }) => medicineName),
      canOrder: prescription.items.some(({ refillable }) => refillable),
      ...originOf(prescription),
    }));
  }
}
