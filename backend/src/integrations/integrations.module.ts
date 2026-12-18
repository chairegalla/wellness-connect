import { Global, Logger, Module, type DynamicModule } from '@nestjs/common';
import { PORT_REGISTRY } from './adapter-registry.js';
import { selectAdapters, type Environment } from './adapter-selection.js';

/**
 * Provides every port, bound to the adapter chosen by configuration. Feature modules inject the
 * port class (for example `SchedulingPort`) and never import an adapter directly.
 */
@Global()
@Module({})
export class IntegrationsModule {
  static forRoot(env: Environment = process.env): DynamicModule {
    const selections = selectAdapters(env);
    const providers = selections.map(({ port, adapter }) => ({
      provide: PORT_REGISTRY[port].port,
      useClass: adapter,
    }));

    new Logger(IntegrationsModule.name).log(
      `Adapters: ${selections.map(({ port, adapterName }) => `${port}=${adapterName}`).join(', ')}`,
    );

    return {
      module: IntegrationsModule,
      providers,
      exports: providers.map((provider) => provider.provide),
    };
  }
}
