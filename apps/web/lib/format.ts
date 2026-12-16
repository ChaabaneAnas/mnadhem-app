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

const SHORT_DATE = new Intl.DateTimeFormat('fr-TN', {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  timeZone: 'Africa/Tunis',
});

/**
 * "16/12/26": the day-first form Tunisia writes, in every language so the
 * digits stay Latin and the column stays narrow. Tunis time, so the server
 * render and the browser agree on the day.
 */
export function formatShortDate(iso: string) {
  return SHORT_DATE.format(new Date(iso));
}

const DATE_TIME = new Intl.DateTimeFormat('fr-TN', {
  dateStyle: 'short',
  timeStyle: 'short',
  hourCycle: 'h23',
  timeZone: 'Africa/Tunis',
});

/** "16/12/2026 01:52", Tunis time: the full form behind a short date. */
export function formatDateTime(iso: string) {
  return DATE_TIME.format(new Date(iso));
}
