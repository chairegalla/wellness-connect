import { Module, type OnApplicationShutdown } from '@nestjs/common';
import { stopTelemetry } from './telemetry.js';

@Module({})
export class TelemetryModule implements OnApplicationShutdown {
  async onApplicationShutdown(): Promise<void> {
    await stopTelemetry();
  }
}
