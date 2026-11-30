/**
 * Shared price parser and currency formatter for Indian Rupee prices.
 */

export function parsePrice(v: string | number | null | undefined): number {
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : 0;
  }
  if (!v) return 0;
  const cleaned = String(v).replace(/[^0-9.]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatPrice(v: string | number | null | undefined): string {
  return parsePrice(v).toLocaleString('en-IN');
}
