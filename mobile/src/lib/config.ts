// The Android emulator reaches the host computer at 10.0.2.2.
// Set EXPO_PUBLIC_API_URL to point the app at another backend.
const ANDROID_EMULATOR_LOCAL_API = 'http://10.0.2.2:3000';

export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? ANDROID_EMULATOR_LOCAL_API;
