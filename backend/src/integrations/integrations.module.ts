import { Global, Logger, Module, type DynamicModule, type OnModuleInit } from '@nestjs/common';
import { PORT_REGISTRY } from './adapter-registry.js';
import { selectAdapters, type Environment } from './adapter-selection.js';
import { MockFileStorageAdapter } from './mock/mock-file-storage.adapter.js';
import { MockFilesController } from './mock/mock-files.controller.js';
import { MockCheckoutController } from './mock/mock-checkout.controller.js';
import { MockPaymentGatewayAdapter } from './mock/mock-payment-gateway.adapter.js';
import { tracePort } from '../telemetry/trace-port.js';

/**
 * Provides every port, bound to the adapter chosen by configuration. Feature modules inject the
 * port class (for example `SchedulingPort`) and never import an adapter directly.
 */
@Global()
@Module({})
export class IntegrationsModule implements OnModuleInit {
  private static summary = '';

  static forRoot(env: Environment = process.env): DynamicModule {
    const selections = selectAdapters(env);
    // NestJS creates the adapter; the port is the same adapter wrapped with a span per call.
    const ports = selections.map(({ port, adapterName, adapter }) => ({
      provide: PORT_REGISTRY[port].port,
      useFactory: (instance: object) => tracePort(port, adapterName, instance),
      inject: [adapter],
    }));

    IntegrationsModule.summary = selections
      .map(({ port, adapterName }) => `${port}=${adapterName}`)
      .join(', ');

    const isUsed = (mock: object) => selections.some(({ adapter }) => adapter === mock);
    return {
      module: IntegrationsModule,
      controllers: [
        ...(isUsed(MockFileStorageAdapter) ? [MockFilesController] : []),
        ...(isUsed(MockPaymentGatewayAdapter) ? [MockCheckoutController] : []),
      ],
      providers: [...selections.map(({ adapter }) => adapter), ...ports],
      exports: ports.map((provider) => provider.provide),
    };
  }

  /** Logged at startup rather than in `forRoot`, which runs before the JSON logger exists. */
  onModuleInit(): void {
    new Logger(IntegrationsModule.name).log(`Adapters: ${IntegrationsModule.summary}`);
  }
}
