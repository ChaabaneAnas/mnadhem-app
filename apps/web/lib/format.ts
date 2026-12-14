export function formatTND(n: string | number) {
  const value = Number(n);
  // Whole dinars stay short; anything else shows its millimes rather than rounding.
  const digits = Number.isInteger(value) ? 0 : 3;
  const text = new Intl.NumberFormat('fr-TN', {
    style: 'currency',
    currency: 'TND',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
  // Isolated left-to-right, so Arabic pages don't flip it to "DT 120".
  return `\u2066${text}\u2069`;
}
