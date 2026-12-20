import type { INestApplication } from '@nestjs/common';
import { PortErrorFilter } from './integrations/port-error.filter.js';

/** Signed webhooks are checked against the exact bytes that were sent. */
export const APP_OPTIONS = { rawBody: true };

/** Settings shared by the real server and the tests. `/health` has no version: load balancers call it. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  app.useGlobalFilters(new PortErrorFilter());
}
