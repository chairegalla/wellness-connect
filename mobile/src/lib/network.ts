import { onlineManager } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { useSyncExternalStore } from 'react';

const apply = ({ isConnected }: Network.NetworkState) =>
  // Null means that the phone does not know. Only a certain "no" counts as offline.
  onlineManager.setOnline(isConnected !== false);

/** Follows the phone's connection. What is on the screen loads again when it comes back. */
export function watchNetwork(): () => void {
  const subscription = Network.addNetworkStateListener(apply);
  Network.getNetworkStateAsync().then(apply, () => undefined);
  return () => subscription.remove();
}

/** False only when the phone itself has no connection, not when the hospital cannot be reached. */
export function useIsOnline(): boolean {
  return useSyncExternalStore(
    (onChange) => onlineManager.subscribe(onChange),
    () => onlineManager.isOnline(),
  );
}
