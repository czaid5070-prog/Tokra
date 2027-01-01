import type { Order } from '../types';

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * Returns the daily PKT order-number prefix, e.g. "TK-1231-" for Dec 31 PKT.
 */
export function getPktOrderPrefix(now: Date = new Date()): string {
  const pkt = new Date(now.getTime() + PKT_OFFSET_MS);
  const mm = String(pkt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(pkt.getUTCDate()).padStart(2, '0');
  return `TK-${mm}${dd}-`;
}

/**
 * Returns true when the search bar is either empty or still holds only the untouched
 * default daily prefix (e.g. "TK-1231-"), so older/yesterday orders stay visible.
 */
export function isUntouchedDefaultPrefix(query: string, defaultPrefix: string): boolean {
  const cleaned = query.trim().replace(/^#/, '').toUpperCase();
  if (!cleaned) return true;
  return cleaned === defaultPrefix.trim().replace(/^#/, '').toUpperCase();
}

/**
 * If the search query starts with an order-number date prefix (e.g. "TK-1215-", "#TK-1215-0004", "TK1215"),
 * resolves the exact calendar dateKey ("YYYY-MM-DD") relative to todayPktKey (handling Dec/Jan year rollover).
 */
export function resolveOrderPrefixDateKey(query: string, todayPktKey: string): string | null {
  const trimmed = query.trim();
  const m = trimmed.match(/^#?TK[- ]?(\d{2})(\d{2})(?:[- ]|$|\d)/i);
  if (!m) return null;

  const month = Number(m[1]);
  const day = Number(m[2]);
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > 31) {
    return null;
  }

  const [todayY, todayM, todayD] = todayPktKey.split('-').map(Number);
  if (!todayY || !todayM || !todayD) return null;
  const todayUtcMs = Date.UTC(todayY, todayM - 1, todayD);

  const buildValidDateKey = (year: number): { key: string; ms: number } | null => {
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (dt.getUTCFullYear() !== year || dt.getUTCMonth() + 1 !== month || dt.getUTCDate() !== day) {
      return null;
    }
    const mm = String(month).padStart(2, '0');
    const dd = String(day).padStart(2, '0');
    return { key: `${year}-${mm}-${dd}`, ms: dt.getTime() };
  };

  const thisYearCandidate = buildValidDateKey(todayY);
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  if (thisYearCandidate && thisYearCandidate.ms <= todayUtcMs + fourteenDaysMs) {
    return thisYearCandidate.key;
  }

  const prevYearCandidate = buildValidDateKey(todayY - 1);
  return prevYearCandidate ? prevYearCandidate.key : thisYearCandidate?.key ?? null;
}

/**
 * Formats a YYYY-MM-DD dateKey into a compact archive badge label like "Dec 15".
 */
export function formatArchiveDayLabel(dateKey: string): string {
  const parts = String(dateKey || '').split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return dateKey;
  const mon = MONTHS_SHORT[parts[1] - 1] ?? String(parts[1]).padStart(2, '0');
  return `${mon} ${parts[2]}`;
}

/**
 * Smart order matcher for Admin Orders and Rider Panel search bars:
 * - Untouched bare default prefix (e.g. "TK-1231-") or empty -> matches all orders (non-hiding).
 * - Matches Order ID (case-insensitive, ignoring #, spaces, hyphens), including shorthand like
 *   "TK-0101-1" -> "#TK-0101-0001".
 * - Matches Customer Name (case-insensitive substring) and Customer Phone (digits-only, 03.../923...).
 */
export function matchesOrderSearch(
  order: Pick<Order, 'orderNumber' | 'customerName' | 'customerPhone'>,
  query: string,
  defaultPrefix: string
): boolean {
  if (isUntouchedDefaultPrefix(query, defaultPrefix)) return true;

  const raw = query.trim();
  const qLower = raw.toLowerCase();
  const qCompact = raw.replace(/[#\s-]+/g, '').toLowerCase();
  const qDigits = raw.replace(/\D/g, '');

  const orderNumRaw = String(order.orderNumber || '').trim();
  const orderNumCompact = orderNumRaw.replace(/[#\s-]+/g, '').toLowerCase();

  // 1. Direct normalized Order ID match (ignoring #, spaces, hyphens)
  if (qCompact && orderNumCompact.includes(qCompact)) {
    return true;
  }

  // 2. Shorthand TK-MMDD-<seq> match (e.g., "TK-0101-1" matches "TK-0101-0001" or "TK-0101-0010")
  const qTkMatch = raw.match(/^#?tk[- ]?(\d{4})[- ]?(\d+)$/i);
  const oTkMatch = orderNumRaw.match(/^#?tk[- ]?(\d{4})[- ]?(\d+)$/i);
  if (qTkMatch && oTkMatch && qTkMatch[1] === oTkMatch[1]) {
    const qSeqRaw = qTkMatch[2];
    const oSeqRaw = oTkMatch[2];
    const qSeqNum = parseInt(qSeqRaw, 10);
    const oSeqNum = parseInt(oSeqRaw, 10);
    if (
      oSeqRaw.includes(qSeqRaw) ||
      oSeqNum === qSeqNum ||
      (Number.isFinite(qSeqNum) && String(oSeqNum).startsWith(String(qSeqNum)))
    ) {
      return true;
    }
  }

  // 3. Customer Name match
  const nameLower = String(order.customerName || '').toLowerCase();
  if (nameLower.includes(qLower)) {
    return true;
  }

  // 4. Customer Phone match (handles 03xx, +923xx, dashes/spaces)
  if (qDigits.length >= 3) {
    const phoneDigits = String(order.customerPhone || '').replace(/\D/g, '');
    if (phoneDigits) {
      if (phoneDigits.includes(qDigits)) return true;
      const qLocal = qDigits.startsWith('92') && qDigits.length >= 4 ? `0${qDigits.slice(2)}` : qDigits;
      const pLocal = phoneDigits.startsWith('92') && phoneDigits.length >= 12 ? `0${phoneDigits.slice(2)}` : phoneDigits;
      if (pLocal.includes(qLocal)) return true;
    }
  }

  return false;
}
