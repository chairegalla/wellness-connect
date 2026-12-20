/** Reads a required setting, or stops the backend at startup with a clear message. */
export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. See backend/.env.example.`);
  return value;
}

/** Reads a list with commas in between. Left empty, it is the default, never an empty list. */
export function listFromEnv(name: string, fallback: string[]): string[] {
  const items = (process.env[name] ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length > 0 ? items : fallback;
}

/** Reads a whole number of at least 1, or stops the backend at startup. */
export function countFromEnv(name: string, fallback: number): number {
  const value = process.env[name]?.trim();
  if (!value) return fallback;
  if (!/^[1-9]\d{0,5}$/.test(value)) throw new Error(`${name} must be a whole number above 0.`);
  return Number(value);
}
