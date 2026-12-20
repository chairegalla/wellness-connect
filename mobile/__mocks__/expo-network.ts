import type { NetworkState } from 'expo-network';

/** Stands in for the phone's connection in every test. */
const listeners = new Set<(state: NetworkState) => void>();
let state: NetworkState = { isConnected: true };

export function setConnected(isConnected: boolean) {
  state = { isConnected };
  for (const listener of listeners) listener(state);
}

export const getNetworkStateAsync = jest.fn(async () => state);
export const addNetworkStateListener = jest.fn((listener: (state: NetworkState) => void) => {
  listeners.add(listener);
  return { remove: () => listeners.delete(listener) };
});
