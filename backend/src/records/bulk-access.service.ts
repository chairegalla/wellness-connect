import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { RedisService } from '../redis/redis.service.js';

/** Far more than an account with 7 people opens in an hour. */
export const MAX_RECORDS_PER_HOUR = 100;
const HOUR_SECONDS = 60 * 60;

/** KEYS: records. ARGV: record, seconds. Returns whether it is new, and how many there are. */
const COUNT_RECORD = `
local isNew = redis.call('SADD', KEYS[1], ARGV[1])
if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
return {isNew, redis.call('SCARD', KEYS[1])}
`;

/**
 * Raises an alert when one account opens very many different records: someone may be copying them.
 * It blocks nothing. A person has to look first, as `docs/incident-response.md` says.
 */
@Injectable()
export class BulkAccessService {
  private readonly logger = new Logger(BulkAccessService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly audit: AuditService,
  ) {}

  /** Never throws: a problem here must not keep patients from their records. */
  async count(accountId: string, kind: string, recordId: string): Promise<void> {
    try {
      const [isNew, count] = (await this.redis.eval(
        COUNT_RECORD,
        1,
        `records-opened:${accountId}`,
        `${kind}:${recordId}`,
        HOUR_SECONDS,
      )) as [number, number];
      // Only the record that goes over the limit, so there is one alert an hour.
      if (isNew !== 1 || count !== MAX_RECORDS_PER_HOUR + 1) return;
      this.logger.warn({ accountId, count }, 'Security: one account opened very many records');
      await this.audit.record({
        actor: { type: 'ACCOUNT', id: accountId },
        action: 'record.bulk_access',
        metadata: { count },
      });
    } catch (error) {
      this.logger.error({ err: error }, 'Opened records were not counted');
    }
  }
}
