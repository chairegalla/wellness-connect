import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { countFromEnv } from './config/env.js';
import { PortErrorFilter } from './integrations/port-error.filter.js';

/** Signed webhooks are checked against the exact bytes that were sent. */
export const APP_OPTIONS = { rawBody: true };

/** Settings shared by the real server and the tests. `/health` has no version: load balancers call it. */
export function configureApp(app: INestApplication): void {
  // Only then is the address of a request that of the patient, and not of the load balancer.
  (app as NestExpressApplication).set('trust proxy', countFromEnv('TRUSTED_PROXIES', 0));
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  app.useGlobalFilters(new PortErrorFilter());
}
