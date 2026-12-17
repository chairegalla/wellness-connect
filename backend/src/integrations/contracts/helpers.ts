import { expect } from 'vitest';
import { PortError, type PortErrorCode } from '../ports/common.js';

/** A contract suite's setup: runs before every test, so each test starts from fresh data. */
export type Setup<T> = () => T | Promise<T>;

export async function expectPortError(
  promise: Promise<unknown>,
  code: PortErrorCode,
): Promise<void> {
  const error = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error, `expected a PortError with code ${code}`).toBeInstanceOf(PortError);
  expect((error as PortError).code).toBe(code);
}

export function expectIsoDateTime(value: string): void {
  expect(Number.isNaN(Date.parse(value)), `${value} is not a date and time`).toBe(false);
}
