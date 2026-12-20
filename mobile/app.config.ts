import type { ConfigContext, ExpoConfig } from 'expo/config';

/** What is added for each kind of build, so that all of them fit on one phone. */
const BUILDS = {
  development: { name: ' (Dev)', id: '.dev' },
  staging: { name: ' (Staging)', id: '.staging' },
  production: { name: '', id: '' },
};

/**
 * Adds to app.json what differs between the builds in eas.json. A build without a safe address of
 * its own API stops here, or it would look for the API of a developer.
 */
export default function appConfig({ config }: ConfigContext): ExpoConfig {
  const base = config as ExpoConfig;
  const env = process.env.EXPO_PUBLIC_APP_ENV ?? 'local';
  if (env === 'local') return base;
  const build = Object.hasOwn(BUILDS, env) ? BUILDS[env as keyof typeof BUILDS] : undefined;
  if (!build) throw new Error(`EXPO_PUBLIC_APP_ENV is not a known environment: ${env}`);
  const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? '';
  if (!/^https:\/\/[^/]+$/.test(apiUrl)) {
    throw new Error(`EXPO_PUBLIC_API_URL of a ${env} build must be https://, without a path`);
  }
  return {
    ...base,
    name: base.name + build.name,
    ios: { ...base.ios, bundleIdentifier: base.ios?.bundleIdentifier + build.id },
    android: { ...base.android, package: base.android?.package + build.id },
  };
}
