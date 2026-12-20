import type { Href } from 'expo-router';

/** The screens that a message may open: every `deepLink` that the backend sends. */
const SCREENS = [
  '/appointment',
  '/claim',
  '/deposit',
  '/devices',
  '/download-data',
  '/family',
  '/order',
  '/payment',
  '/policy',
  '/prescription',
  '/report',
  '/visit',
];

/** Null for a message that opens nothing, or a screen that this version of the app does not have. */
export function screenOf(deepLink: string | null): Href | null {
  const path = deepLink?.split('?')[0];
  return path && SCREENS.includes(path) ? (deepLink as Href) : null;
}
