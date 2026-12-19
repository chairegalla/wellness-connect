import type { INestApplication } from '@nestjs/common';

/** Settings shared by the real server and the tests. `/health` has no version: load balancers call it. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('v1', { exclude: ['health'] });
}
