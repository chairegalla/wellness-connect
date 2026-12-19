import i18n from 'i18next';

/** An amount in paise as rupees: 60000 becomes ₹600. Paise are shown only when there are any. */
export function formatRupees(paise: number): string {
  return new Intl.NumberFormat(`${i18n.language}-IN`, {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}
