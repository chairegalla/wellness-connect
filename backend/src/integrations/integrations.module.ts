import { Global, Logger, Module, type DynamicModule, type OnModuleInit } from '@nestjs/common';
import { PORT_REGISTRY } from './adapter-registry.js';
import { selectAdapters, type Environment } from './adapter-selection.js';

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
    const providers = selections.map(({ port, adapter }) => ({
      provide: PORT_REGISTRY[port].port,
      useClass: adapter,
    }));

    IntegrationsModule.summary = selections
      .map(({ port, adapterName }) => `${port}=${adapterName}`)
      .join(', ');

    return {
      module: IntegrationsModule,
      providers,
      exports: providers.map((provider) => provider.provide),
    };
  }

  /** Logged at startup rather than in `forRoot`, which runs before the JSON logger exists. */
  onModuleInit(): void {
    new Logger(IntegrationsModule.name).log(`Adapters: ${IntegrationsModule.summary}`);
  }
}
