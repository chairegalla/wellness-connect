import type { Branch } from '@wellness/contracts';
import { Platform } from 'react-native';

/** Opens the maps app with the way to a branch. Without an exact place, it looks up the address. */
export function directionsUrl({ name, address, mapLocation }: Branch): string {
  const destination = encodeURIComponent(
    mapLocation ? `${mapLocation.latitude},${mapLocation.longitude}` : `${name}, ${address}`,
  );
  return Platform.OS === 'ios'
    ? `https://maps.apple.com/?daddr=${destination}`
    : `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}
