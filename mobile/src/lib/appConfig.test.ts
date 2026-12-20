import type { ExpoConfig } from 'expo/config';
import appConfig from '../../app.config';
import app from '../../app.json';
import eas from '../../eas.json';

const setEnv = (env?: string, apiUrl?: string) => {
  // Changed in place: Expo holds on to this object.
  const values = { EXPO_PUBLIC_APP_ENV: env, EXPO_PUBLIC_API_URL: apiUrl };
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
};
const configFor = (env?: string, apiUrl?: string) => {
  setEnv(env, apiUrl);
  return appConfig({ config: app.expo as ExpoConfig } as Parameters<typeof appConfig>[0]);
};
const { EXPO_PUBLIC_APP_ENV, EXPO_PUBLIC_API_URL } = process.env;
afterEach(() => setEnv(EXPO_PUBLIC_APP_ENV, EXPO_PUBLIC_API_URL));

const API = 'https://api.example';

it('leaves the app as it is on the computer of a developer', () => {
  expect(configFor()).toEqual(app.expo);
});

it('gives each build its own app, so that they fit on one phone', () => {
  const builds = Object.keys(eas.build).map((env) => configFor(env, API));
  expect(builds).toHaveLength(3);
  expect(new Set(builds.map(({ android }) => android?.package)).size).toBe(3);
  expect(new Set(builds.map(({ ios }) => ios?.bundleIdentifier)).size).toBe(3);
  expect(configFor('production', API)).toEqual(app.expo);
});

it('each profile names its own environment and update channel', () => {
  for (const [name, { channel, env }] of Object.entries(eas.build)) {
    expect([channel, env.EXPO_PUBLIC_APP_ENV]).toEqual([name, name]);
  }
});

it.each([undefined, '', 'http://api.example', 'https://api.example/', 'https://'])(
  'stops a build whose API address is %p',
  (apiUrl) => {
    expect(() => configFor('staging', apiUrl)).toThrow('EXPO_PUBLIC_API_URL');
  },
);

it('stops a build for an environment it does not know', () => {
  expect(() => configFor('stagging', API)).toThrow('stagging');
});
