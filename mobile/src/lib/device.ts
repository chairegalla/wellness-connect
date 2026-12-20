import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const DEVICE_ID_KEY = 'device-id';

export type DeviceInfo = { deviceId: string; deviceModel: string; platform: 'ANDROID' | 'IOS' };

let deviceId: Promise<string> | undefined;

/** A random ID for this installation, so that the patient can recognise and sign out this phone. */
async function loadDeviceId(): Promise<string> {
  const saved = await SecureStore.getItemAsync(DEVICE_ID_KEY).catch(() => null);
  if (saved) return saved;
  const created = Crypto.randomUUID();
  await SecureStore.setItemAsync(DEVICE_ID_KEY, created).catch(() => undefined);
  return created;
}

export function getDeviceId(): Promise<string> {
  deviceId ??= loadDeviceId();
  return deviceId;
}

export async function getDevice(): Promise<DeviceInfo> {
  return {
    deviceId: await getDeviceId(),
    deviceModel: Device.modelName?.trim().slice(0, 100) || 'Unknown phone',
    platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
  };
}
