import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { IsoDate } from '../ports/common.js';
import { buildPatients, mapById } from './fixtures/index.js';
import { HisPatientPort, type HisPatient, type NewHisPatient } from '../ports/his-patient.port.js';

@Injectable()
export class MockHisPatientAdapter implements HisPatientPort {
  protected readonly patients: Map<string, HisPatient> = mapById(
    buildPatients(new Date()),
    'patientId',
  );

  async findByMobileAndDateOfBirth(mobile: string, dateOfBirth: IsoDate): Promise<HisPatient[]> {
    return [...this.patients.values()].filter(
      (patient) => patient.mobile === mobile && patient.dateOfBirth === dateOfBirth,
    );
  }

  async getPatient(patientId: string): Promise<HisPatient | null> {
    return this.patients.get(patientId) ?? null;
  }

  async createPatient(input: NewHisPatient): Promise<HisPatient> {
    const { branchId, ...details } = input;
    const patient: HisPatient = {
      ...details,
      patientId: `MRN-${randomUUID()}`,
      registeredBranchId: branchId,
    };
    this.patients.set(patient.patientId, patient);
    return patient;
  }
}
