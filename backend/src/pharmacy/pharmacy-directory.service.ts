import { HttpStatus, Injectable } from '@nestjs/common';
import { OpenScheduleService } from '../app-config/open-schedule.service.js';
import { apiError } from '../config/api-error.js';
import { PharmacyPort, type Pharmacy } from '../integrations/ports/pharmacy.port.js';
import type { Branch } from '../integrations/ports/scheduling.port.js';

export interface PharmacyView extends Pick<
  Branch,
  'branchId' | 'name' | 'city' | 'address' | 'phone'
> {
  /** Null when this branch does not deliver. */
  delivery: {
    feePaise: number;
    freeFromPaise: number | null;
    minimumPaise: number;
    /** Null when no PIN code was asked about. */
    coversPincode: boolean | null;
  } | null;
}

/** The branch pharmacies that patients can order from now. */
@Injectable()
export class PharmacyDirectoryService {
  constructor(
    private readonly pharmacy: PharmacyPort,
    private readonly schedule: OpenScheduleService,
  ) {}

  async list(pincode?: string): Promise<PharmacyView[]> {
    const [branches, pharmacies] = await Promise.all([
      this.schedule.listBranches(),
      this.pharmacy.listPharmacies(),
    ]);
    return branches.flatMap(({ branchId, name, city, address }) => {
      const pharmacy = pharmacies.find((item) => item.branchId === branchId);
      if (!pharmacy) return [];
      const { phone, delivery } = pharmacy;
      return {
        branchId,
        name,
        city,
        address,
        phone,
        delivery: delivery
          ? {
              feePaise: delivery.feePaise,
              freeFromPaise: delivery.freeFromPaise ?? null,
              minimumPaise: delivery.minimumPaise,
              coversPincode: pincode ? delivery.pincodes.includes(pincode) : null,
            }
          : null,
      };
    });
  }

  /** The pharmacies that patients can order from, with the one they chose. */
  async open(branchId: string): Promise<{ chosen: Pharmacy; all: Pharmacy[] }> {
    const [branches, pharmacies] = await Promise.all([
      this.schedule.listBranches(),
      this.pharmacy.listPharmacies(),
    ]);
    const all = pharmacies.filter((pharmacy) =>
      branches.some((branch) => branch.branchId === pharmacy.branchId),
    );
    const chosen = all.find((pharmacy) => pharmacy.branchId === branchId);
    if (chosen) return { chosen, all };
    throw apiError(HttpStatus.BAD_REQUEST, 'BRANCH_NOT_FOUND', 'Choose a branch from the list.');
  }
}
