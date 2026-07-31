/**
 * All amounts in the system are integer MINOR UNITS (cents for USD).
 * Never store or reason about money as floats.
 */

export function isValidMinor(amount: number): boolean {
  return Number.isInteger(amount) && amount >= 0 && Number.isFinite(amount);
}

/** Parse a human dollar string/number ("$1,000", 1000, "1000.50") to minor units. */
export function toMinor(dollars: number | string): number {
  const n = typeof dollars === 'string' ? Number(dollars.replace(/[$,\s]/g, '')) : dollars;
  if (!Number.isFinite(n)) throw new Error(`invalid amount: ${dollars}`);
  return Math.round(n * 100);
}

/** Format minor units as a currency string, e.g. 50000 -> "$500.00". */
export function formatMinor(minor: number, currency = 'USD'): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  const grouped = whole.toLocaleString('en-US');
  const symbol = currency === 'USD' ? '$' : '';
  return `${sign}${symbol}${grouped}.${cents.toString().padStart(2, '0')}`;
}
