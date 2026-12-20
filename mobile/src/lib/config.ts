import app from '../../app.json';

// The Android emulator reaches the host computer at 10.0.2.2.
// Set EXPO_PUBLIC_API_URL to point the app at another backend.
const ANDROID_EMULATOR_LOCAL_API = 'http://10.0.2.2:3000';

export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL ?? ANDROID_EMULATOR_LOCAL_API;

/** The version of this app. */
export const APP_VERSION = app.expo.version;

// The Android page. An iPhone needs the App Store page, which exists after the first release.
export const STORE_URL =
  'https://play.google.com/store/apps/details?id=com.wellnesshospital.connect';

/** Built into the app, so the call works with no connection to the backend. */
export const EMERGENCY_PHONE = '+919559551955';

// The hospital's website texts, until the app has its own (they must match POLICY_VERSIONS).
export const TERMS_URL = 'https://wellnesshospitals.in/terms-of-service/';
export const PRIVACY_URL = 'https://wellnesshospitals.in/privacy-policy/';
