import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import { InsurancePort } from '../integrations/ports/insurance.port.js';
import { PolicyStatusService, type PolicyWithPatient } from './policy-status.service.js';

/** Sends new and changed policies to the insurance desk to verify. Safe to repeat. */
@Injectable()
export class PolicySubmissionService {
  private readonly logger = new Logger(PolicySubmissionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: FileStorage,
    private readonly insurance: InsurancePort,
    private readonly states: PolicyStatusService,
  ) {}

  /** One that fails does not hold up the others, and is tried again in the next run. */
  async sendNew(): Promise<void> {
    const policies = await this.prisma.insurancePolicy.findMany({
      where: { submittedAt: null },
      include: { profile: { select: { hisPatientId: true } } },
      orderBy: { updatedAt: 'asc' },
    });
    let failed = 0;
    for (const policy of policies) {
      try {
        await this.send(policy);
      } catch (error) {
        failed += 1;
        this.logger.error({ err: error, policyId: policy.id }, 'Policy not sent');
      }
    }
    if (failed > 0) throw new Error(`${failed} policies could not be sent`);
  }

  private async send(policy: PolicyWithPatient): Promise<void> {
    await this.insurance.submitPolicy({
      ...this.states.details(policy),
      cardFront: await this.storage.read(policy.cardFrontKey),
      cardBack: await this.storage.read(policy.cardBackKey),
    });
    // If the patient has changed it in the meantime, the next run sends it again.
    await this.prisma.insurancePolicy.updateMany({
      where: { id: policy.id, updatedAt: policy.updatedAt },
      data: { submittedAt: new Date() },
    });
  }
}
