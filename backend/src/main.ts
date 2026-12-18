import './config/load-env.js';
import { startTelemetry } from './telemetry/telemetry.js';

startTelemetry();

// Imported only now, so that telemetry can observe the modules NestJS loads.
const { bootstrap } = await import('./bootstrap.js');
await bootstrap();
