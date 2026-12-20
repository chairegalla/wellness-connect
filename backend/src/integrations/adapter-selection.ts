import type { Type } from '@nestjs/common';
import {
  DEFAULT_ADAPTER,
  PORT_REGISTRY,
  type PortName,
  type PortRegistration,
} from './adapter-registry.js';

export interface AdapterSelection {
  port: PortName;
  adapterName: string;
  adapter: Type<unknown>;
}

export type Environment = Record<string, string | undefined>;

/**
 * Picks the adapter for every port from environment variables such as `SCHEDULING_ADAPTER=mock`.
 * A port with no setting uses the mock adapter. An unknown name throws, so a typo stops the
 * backend at startup instead of silently falling back to mock data. For the same reason real
 * patients (`APP_ENV=production`) get no mock at all: one of them would let malware through.
 */
export function selectAdapters(env: Environment): AdapterSelection[] {
  const entries = Object.entries(PORT_REGISTRY) as [PortName, PortRegistration][];
  const problems: string[] = [];

  const selections = entries.flatMap(([port, registration]) => {
    const adapterName = env[registration.envVar]?.trim().toLowerCase() || DEFAULT_ADAPTER;
    const adapter = registration.adapters[adapterName];
    if (!adapter) {
      const available = Object.keys(registration.adapters).join(', ');
      problems.push(`${registration.envVar}="${adapterName}" (available: ${available})`);
      return [];
    }
    if (env.APP_ENV?.trim() === 'production' && adapterName === DEFAULT_ADAPTER) {
      problems.push(`${registration.envVar} is a mock, which production must not use`);
      return [];
    }
    return [{ port, adapterName, adapter }];
  });

  if (problems.length > 0) {
    throw new Error(`Integration adapters are not set up: ${problems.join('; ')}`);
  }
  return selections;
}
