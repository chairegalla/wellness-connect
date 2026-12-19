/** Stands in for the phone's encrypted storage: `jest.mock('expo-secure-store', ...)`. */
export const stored = new Map<string, string>();

export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 1;
export const getItemAsync = jest.fn(async (key: string) => stored.get(key) ?? null);
export const setItemAsync = jest.fn(async (key: string, value: string) => {
  stored.set(key, value);
});
export const deleteItemAsync = jest.fn(async (key: string) => {
  stored.delete(key);
});
