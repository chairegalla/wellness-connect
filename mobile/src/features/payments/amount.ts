/** Reads rupees as a patient types them: "1,500" or "99.50". Null when it is no amount. */
export function toPaise(text: string): number | null {
  const clean = text.replace(/[\s,₹]/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}
