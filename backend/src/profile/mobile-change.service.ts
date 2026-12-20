import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { OtpService } from '../auth/otp.service.js';
import type { RequestInfo, PhoneInfo } from '../auth/request-info.js';
import { apiError } from '../config/api-error.js';
import { isUniqueViolation } from '../database/errors.js';
import { PrismaService } from '../database/prisma.service.js';

/** Moves an account to a new mobile number, once its owner has entered a code sent to it. */
@Injectable()
export class MobileChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly otp: OtpService,
  ) {}

  /** Does not say whether the number has an account: only its owner learns that, after the code. */
  async requestCode(accountId: string, mobile: string, phone: PhoneInfo): Promise<void> {
    const account = await this.prisma.account.findUniqueOrThrow({ where: { id: accountId } });
    if (account.mobile === mobile) {
      throw apiError(HttpStatus.BAD_REQUEST, 'SAME_MOBILE', 'This is already your mobile number.');
    }
    await this.otp.request(mobile, 'mobile-change', phone);
  }

  async change(accountId: string, mobile: string, code: string, info: RequestInfo): Promise<void> {
    await this.otp.check(mobile, 'mobile-change', code);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.account.update({ where: { id: accountId }, data: { mobile } });
        await tx.profile.updateMany({
          where: { links: { some: { accountId, relationship: 'SELF', endedAt: null } } },
          data: { mobile },
        });
        await this.audit.record(
          {
            actor: { type: 'ACCOUNT', id: accountId },
            action: 'account.mobile_changed',
            entity: { type: 'account', id: accountId },
            ...info,
          },
          tx,
        );
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      throw apiError(
        HttpStatus.CONFLICT,
        'MOBILE_IN_USE',
        'Another account already uses this number.',
      );
    }
  }
}
