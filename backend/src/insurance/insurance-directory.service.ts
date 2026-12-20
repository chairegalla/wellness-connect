import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../config/api-error.js';
import { InsurancePort, type Insurer } from '../integrations/ports/insurance.port.js';
import { SchedulingPort, type Branch } from '../integrations/ports/scheduling.port.js';

export type BranchName = Pick<Branch, 'branchId' | 'name' | 'city'>;

/** Looks up the insurers and branches that policies and claims refer to. */
@Injectable()
export class InsuranceDirectoryService {
  constructor(
    private readonly insurance: InsurancePort,
    private readonly scheduling: SchedulingPort,
  ) {}

  async listInsurers(): Promise<Insurer[]> {
    const insurers = await this.insurance.listInsurers();
    return insurers
      .map(({ insurerId, name, kind, cashlessBranchIds }) => ({
        insurerId,
        name,
        kind,
        cashlessBranchIds,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async requireInsurer(insurerId: string): Promise<void> {
    const insurers = await this.insurance.listInsurers();
    if (insurers.some((insurer) => insurer.insurerId === insurerId)) return;
    throw apiError(HttpStatus.BAD_REQUEST, 'INSURER_NOT_FOUND', 'Choose an insurer from the list.');
  }

  /** Reads both lists once. A lookup gives null for what is no longer listed. */
  async names() {
    const [insurers, branches] = await Promise.all([
      this.insurance.listInsurers(),
      this.scheduling.listBranches(),
    ]);
    return {
      insurer: (id: string): Insurer | null =>
        insurers.find(({ insurerId }) => insurerId === id) ?? null,
      branch: (id: string): BranchName | null => {
        const branch = branches.find(({ branchId }) => branchId === id);
        return branch ? { branchId: id, name: branch.name, city: branch.city } : null;
      },
    };
  }
}
