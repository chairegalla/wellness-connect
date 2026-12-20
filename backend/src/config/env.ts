/** Reads a required setting, or stops the backend at startup with a clear message. */
export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. See backend/.env.example.`);
  return value;
}

/** Reads a whole number of at least 1, or stops the backend at startup. */
export function countFromEnv(name: string, fallback: number): number {
  const value = process.env[name]?.trim();
  if (!value) return fallback;
  if (!/^[1-9]\d{0,5}$/.test(value)) throw new Error(`${name} must be a whole number above 0.`);
  return Number(value);
}
