import * as SecureStore from 'expo-secure-store';
import type { z } from 'zod';

/** Encrypted by the phone, readable only while it is unlocked, and never copied to another one. */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** Returns null if nothing is saved. Throws if what is saved can no longer be read. */
export async function readSecure<Schema extends z.ZodType>(
  key: string,
  schema: Schema,
): Promise<z.infer<Schema> | null> {
  const saved = await SecureStore.getItemAsync(key, OPTIONS);
  return saved ? schema.parse(JSON.parse(saved)) : null;
}

let lastWrite: Promise<unknown> = Promise.resolve();

/** Saves a value, or removes it when given null. Writes happen in the order they were asked. */
export function writeSecure(key: string, value: object | null): Promise<void> {
  const write = lastWrite.then(() =>
    value
      ? SecureStore.setItemAsync(key, JSON.stringify(value), OPTIONS)
      : SecureStore.deleteItemAsync(key, OPTIONS),
  );
  lastWrite = write.catch(() => undefined);
  return write;
}
