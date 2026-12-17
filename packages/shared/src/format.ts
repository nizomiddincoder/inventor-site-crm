/** Formatting helpers shared by API (CSV export) and Web UI. */

export function formatCurrency(amount: number | null | undefined, currency = 'UZS'): string {
  const n = Number(amount ?? 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(Math.round(n));
  const grouped = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const suffix = currency === 'UZS' ? 'so‘m' : currency;
  return `${sign}${grouped} ${suffix}`;
}

export function formatNumber(value: number | null | undefined): string {
  return Math.round(Number(value ?? 0))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** DD.MM.YYYY */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${d.getFullYear()}`;
}

/** HH:mm (24-hour) */
export function formatTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return typeof value === 'string' ? value : '—';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** HH:mm string ("09:30") validation, used by schedule collision logic. */
export function isValidTimeString(value: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
}

/** Minutes since midnight for "HH:mm". */
export function timeToMinutes(value: string): number {
  const [h, m] = value.split(':');
  return Number(h) * 60 + Number(m);
}

/** YYYY-MM-DD for <input type="date"> and API date params (local timezone). */
export function toDateInput(value: string | Date | null | undefined): string {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Uzbek mobile number → "+998XXXXXXXXX", or null if it is not one.
 * Accepts "+998 90 123-45-67", "998901234567", "901234567", "(90) 123 45 67", "8 90 1234567".
 */
export function normalizeUzPhone(raw: string | null | undefined): string | null {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('8')) digits = digits.slice(1); // old "8 90 …" dialing
  if (digits.length === 9) digits = `998${digits}`;
  if (digits.length !== 12 || !digits.startsWith('998')) return null;
  // Subscriber part must start with a real operator/area digit (not 0).
  if (digits[3] === '0') return null;
  return `+${digits}`;
}

export function percent(part: number, total: number): number {
  if (!total) return 0;
  return Math.round((part / total) * 100);
}
