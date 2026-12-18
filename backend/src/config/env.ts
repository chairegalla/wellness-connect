/** Reads a required setting, or stops the backend at startup with a clear message. */
export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not set. See backend/.env.example.`);
  return value;
}
