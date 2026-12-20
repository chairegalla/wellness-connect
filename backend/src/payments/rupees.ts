const FORMAT = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** For example "Rs 1,20,000.00". The fonts built into PDF readers have no rupee sign. */
export function formatRupees(paise: number): string {
  return `Rs ${FORMAT.format(paise / 100)}`;
}
