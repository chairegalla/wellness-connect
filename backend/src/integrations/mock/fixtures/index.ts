export * from './clock.js';
export * from './insurance.js';
export * from './organisation.js';
export * from './patients.js';
export * from './pharmacy.js';

/** A fresh copy of the items, keyed by `key`, so one adapter's changes never leak into another. */
export function mapById<T, K extends keyof T>(items: readonly T[], key: K): Map<T[K], T> {
  return new Map(items.map((item) => [item[key], structuredClone(item)]));
}
