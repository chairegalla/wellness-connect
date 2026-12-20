// Fails when package-lock.json holds a package for advertising or for tracking people. The app has
// health data, so none of these may be in it (openspec/specs/security-privacy), not even as a
// package of another package. Run it with `npm run check:packages`.
/* global console */
import { readFileSync } from 'node:fs';
import process from 'node:process';

/** A name that ends with `*` stands for every package that starts like it. */
const DENIED = [
  // Advertising
  '@react-native-admob/*',
  '@react-native-firebase/admob',
  'expo-ads-*',
  'expo-tracking-transparency',
  'react-native-admob*',
  'react-native-applovin-max',
  'react-native-google-mobile-ads',
  'react-native-unity-ads*',
  // Where installs come from, and following people across apps
  '@adjustcom/*',
  '@segment/*',
  'react-native-adjust',
  'react-native-appsflyer',
  'react-native-branch',
  'react-native-singular*',
  // Social networks and advertising networks
  'react-native-fbads',
  'react-native-fbsdk*',
  'react-native-tiktok*',
  // Uses the advertising ID
  '@react-native-firebase/analytics',
  'expo-firebase-analytics',
  // Marketing profiles
  '@braze/*',
  '@moengage/*',
  'clevertap-react-native',
  'react-native-moengage',
  'react-native-webengage',
  // Records the screen, which shows health data
  '@fullstory/*',
  '@hotjar/*',
  '@microsoft/react-native-clarity',
  '@smartlook/*',
  'react-native-smartlook-analytics',
  'react-native-uxcam',
];

const isDenied = (name) =>
  DENIED.some((entry) =>
    entry.endsWith('*') ? name.startsWith(entry.slice(0, -1)) : name === entry,
  );

const lock = JSON.parse(readFileSync(process.argv[2] ?? 'package-lock.json', 'utf8'));
// The name is the last part of the path. `name` is set when it was installed under another name.
const names = Object.entries(lock.packages).map(
  ([path, { name }]) => name ?? path.split('node_modules/').at(-1),
);
const found = [...new Set(names.filter(isDenied))];
if (found.length) {
  console.error(`Not allowed in this app, because they advertise or track: ${found.join(', ')}`);
  process.exit(1);
}
console.log(`None of the ${names.length} packages is on the list of denied ones.`);
