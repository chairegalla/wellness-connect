import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../config/api-error.js';
import { requireEnv } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { PharmacyPort } from '../integrations/ports/pharmacy.port.js';
import { matchingAllergies, nameWords, type CheckedMedicine } from './allergy-match.js';

/** Compares medicines with the allergies on the profile before they are saved. */
@Injectable()
export class AllergyCheckService {
  private readonly branchId = requireEnv('MAIN_BRANCH_ID');

  constructor(
    private readonly prisma: PrismaService,
    private readonly pharmacy: PharmacyPort,
  ) {}

  /**
   * Returns the medicines that match an allergy, which the patient has confirmed. Refuses them if
   * they have not.
   */
  async review<T extends CheckedMedicine>(
    profileId: string,
    medicines: T[],
    isConfirmed: boolean,
  ): Promise<Set<T>> {
    const { allergies } = await this.prisma.profile.findUniqueOrThrow({ where: { id: profileId } });
    const found = new Map<T, string[]>();
    if (allergies.length === 0) return new Set();
    for (const medicine of medicines) {
      const ingredients = medicine.ingredients.length
        ? medicine.ingredients
        : await this.lookUp(medicine.name);
      const matches = matchingAllergies({ name: medicine.name, ingredients }, allergies);
      if (matches.length > 0) found.set(medicine, matches);
    }
    if (found.size > 0 && !isConfirmed) {
      throw apiError(
        HttpStatus.CONFLICT,
        'ALLERGY_MATCH',
        'This medicine matches an allergy on the profile.',
        { matches: [...found].map(([{ name }, matches]) => ({ name, allergies: matches })) },
      );
    }
    return new Set(found.keys());
  }

  /**
   * The ingredients of a medicine that the patient typed in, from the pharmacy's catalog. Every
   * medicine that starts with the same word counts: a warning too many is better than none. If the
   * pharmacy does not answer, the medicine is not saved, because nobody would notice the gap.
   */
  private async lookUp(name: string): Promise<string[]> {
    const [brand] = nameWords(name);
    if (!brand) return [];
    const medicines = await this.pharmacy.searchCatalog(brand, this.branchId);
    return medicines
      .filter((medicine) => nameWords(medicine.name)[0] === brand)
      .map(({ genericName }) => genericName);
  }
}
