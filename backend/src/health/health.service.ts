import { Injectable } from '@nestjs/common';

export type HealthStatus = {
  status: 'ok';
  uptimeSeconds: number;
};

/**
 * Liveness only: reports that the API process is up.
 * Database and Redis readiness checks are added with the data layer (task 2.3).
 */
@Injectable()
export class HealthService {
  check(): HealthStatus {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }
}
