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
 * backend at startup instead of silently falling back to mock data.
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
    return [{ port, adapterName, adapter }];
  });

  if (problems.length > 0) {
    throw new Error(`Unknown integration adapter: ${problems.join('; ')}`);
  }
  return selections;
}
