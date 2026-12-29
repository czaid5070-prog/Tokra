// v3 - Tokra calculations without colonies, with 2 payment methods & 3 delivery slots
import type {
  AllahFundEntry,
  BusinessSettings,
  CapitalLoan,
  CapitalRepayment,
  CapitalTransaction,
  CartItem,
  CategorySalesRow,
  DailySummary,
  DeliverySlot,
  Expense,
  FridaySplitBreakdown,
  InvestmentFundEntry,
  OnlinePaymentMode,
  Order,
  OrderItem,
  PartnerLedgerEntry,
  PartnerRunningLedgerRow,
  PaymentChannel,
  PaymentMethod,
  PersonCapitalSummary,
  Product,
  Purchase,
  SupplierPayment,
  TeamRole,
  TijoriSummary,
} from '../types';

export function getTodayDateKey(date: Date = new Date()): string {
  const pkt = new Date(date.getTime() + 5 * 60 * 60 * 1000);
  const y = pkt.getUTCFullYear();
  const m = String(pkt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(pkt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayDateKey(date: Date = new Date()): string {
  return getTodayDateKey(new Date(date.getTime() - 24 * 60 * 60 * 1000));
}

/**
 * Canonical PKT (UTC+5) YYYY-MM-DD order placement date derived from `createdAt`
 * (handles SQLite UTC `YYYY-MM-DD HH:MM:SS` and ISO-8601 strings) with safe fallback to `dateKey`.
 */
export function getOrderDateKeyPkt(createdAt?: unknown, fallbackDateKey?: string | null): string {
  if (createdAt instanceof Date && Number.isFinite(createdAt.getTime())) {
    return getTodayDateKey(createdAt);
  }
  if (typeof createdAt === 'number' && Number.isFinite(createdAt)) {
    return getTodayDateKey(new Date(createdAt));
  }
  if (
    createdAt &&
    typeof createdAt === 'object' &&
    'toDate' in createdAt &&
    typeof (createdAt as { toDate?: unknown }).toDate === 'function'
  ) {
    const d = (createdAt as { toDate: () => Date }).toDate();
    if (d instanceof Date && Number.isFinite(d.getTime())) {
      return getTodayDateKey(d);
    }
  }
  const raw = typeof createdAt === 'string' ? createdAt.trim() : '';
  if (raw) {
    const normalizedIso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)
      ? `${raw.replace(' ', 'T')}Z`
      : raw;
    const ms = Date.parse(normalizedIso);
    if (Number.isFinite(ms)) {
      return getTodayDateKey(new Date(ms));
    }
  }
  const fb = String(fallbackDateKey ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(fb)) return fb;
  return getTodayDateKey();
}

export function generateUnguessableOrderId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let randomPart = '';
  const bytes = new Uint8Array(22);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      randomPart += chars[bytes[i] % chars.length];
    }
  } else {
    for (let i = 0; i < 22; i++) {
      randomPart += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return `ord_${randomPart}`;
}

export function generateOrderNumber(date: Date = new Date()): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `TK-${mm}${dd}-${rand}`;
}

export function normalizePakistaniPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0092') && digits.length === 14 && digits[4] === '3') {
    return `0${digits.slice(4)}`;
  }
  if (digits.startsWith('92') && digits.length === 12 && digits[2] === '3') {
    return `0${digits.slice(2)}`;
  }
  if (digits.startsWith('3') && digits.length === 10) {
    return `0${digits}`;
  }
  if (digits.startsWith('03') && digits.length === 11) {
    return digits;
  }
  return digits;
}

export function sanitizePhone(raw: string): string {
  const normalized = normalizePakistaniPhone(raw);
  if (normalized.startsWith('03') && normalized.length === 11) return `92${normalized.slice(1)}`;
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('0092')) return digits.slice(2);
  return digits;
}

export const ARIFWALA_CENTER = { lat: 30.2906, lng: 73.0652 } as const;
export const ARIFWALA_MAX_DELIVERY_RADIUS_KM = 15;

export function calculateDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function isWithinArifwalaDeliveryZone(
  lat: number,
  lng: number,
  maxRadiusKm: number = ARIFWALA_MAX_DELIVERY_RADIUS_KM
): { inside: boolean; distanceKm: number } {
  const distanceKm = calculateDistanceKm(ARIFWALA_CENTER.lat, ARIFWALA_CENTER.lng, lat, lng);
  return { inside: distanceKm <= maxRadiusKm, distanceKm };
}

export function formatRs(amount: number): string {
  const rounded = Math.round(Number.isFinite(amount) ? amount : 0);
  return `Rs ${rounded.toLocaleString('en-PK')}`;
}

/**
 * Normalizes product display names to clean Title Case (e.g. "pea" -> "Pea",
 * "grapes" -> "Grapes", "fresh green chilli" -> "Fresh Green Chilli")
 * while preserving unit/parenthetical tokens like "(1kg)" or "kg".
 */
export function formatProductName(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  return trimmed
    .split(/\s+/)
    .map((word) => {
      // Preserve parenthetical weight/unit tokens like (250g), (1kg), or pure numbers
      if (/^\(?\d+[a-zA-Z]*\)?$/.test(word)) return word;
      // Preserve intentional all-caps acronyms of 2-4 letters like BBQ, VIP, KG
      if (/^[A-Z]{2,4}$/.test(word)) return word;
      return word.replace(/^([^a-zA-Z]*)([a-zA-Z])(.*)$/, (_, lead: string, first: string, rest: string) => {
        return `${lead}${first.toUpperCase()}${rest}`;
      });
    })
    .join(' ');
}

/**
 * Builds the live Storefront Top Announcement Marquee delivery segment strictly
 * from Admin Store Settings (zero hardcoded rates).
 */
export function buildAnnouncementMarqueeText(settings: {
  standardDeliveryFee?: number;
  deliveryFee?: number;
  freeDeliveryAbove?: number;
}): string {
  const rawFee = settings.standardDeliveryFee ?? settings.deliveryFee ?? 0;
  const standardFee = Math.max(0, Math.round(Number.isFinite(rawFee) ? rawFee : 0));
  const rawFree = settings.freeDeliveryAbove ?? 0;
  const freeAbove = Math.max(0, Math.round(Number.isFinite(rawFree) ? rawFree : 0));

  let deliverySegment: string;
  if (standardFee === 0) {
    deliverySegment = 'FREE DELIVERY ON ALL ORDERS';
  } else if (freeAbove > 0) {
    deliverySegment = `ORDERS BELOW RS. ${freeAbove.toLocaleString('en-PK')}: RS. ${standardFee.toLocaleString('en-PK')} DELIVERY  •  RS. ${freeAbove.toLocaleString('en-PK')} & ABOVE: FREE DELIVERY`;
  } else {
    deliverySegment = `STANDARD DELIVERY FEE: RS. ${standardFee.toLocaleString('en-PK')}`;
  }

  return `${deliverySegment}  •  100% FRESHNESS & QUALITY GUARANTEE  •  FRESH SABZI & FRUITS DELIVERED DAILY IN ARIFWALA  •  CASH ON DELIVERY AVAILABLE`;
}

export function calculateFreeDeliveryProgress(
  subtotal: number,
  standardDeliveryFee: number,
  freeDeliveryAbove: number
): {
  showBar: boolean;
  unlocked: boolean;
  remaining: number;
  progressPct: number;
} {
  const safeSub = Math.max(0, Math.round(Number.isFinite(subtotal) ? subtotal : 0));
  const safeFee = Math.max(0, Math.round(Number.isFinite(standardDeliveryFee) ? standardDeliveryFee : 0));
  const safeThreshold = Math.max(0, Math.round(Number.isFinite(freeDeliveryAbove) ? freeDeliveryAbove : 0));
  if (safeFee <= 0 || safeThreshold <= 0) {
    return { showBar: false, unlocked: safeFee === 0, remaining: 0, progressPct: safeFee === 0 ? 100 : 0 };
  }
  const remaining = Math.max(0, safeThreshold - safeSub);
  const progressPct = Math.min(100, Math.round((safeSub / safeThreshold) * 1000) / 10);
  return {
    showBar: true,
    unlocked: remaining === 0,
    remaining,
    progressPct,
  };
}

export function formatQtyLabel(qty: number, unit: 'kg' | 'dozen' | 'bunch'): string {
  if (unit === 'kg') {
    if (qty < 1) {
      const grams = Math.round(qty * 1000);
      return `${grams}g`;
    }
    const clean = Number(qty.toFixed(2));
    return `${clean} kg`;
  }
  if (unit === 'dozen') {
    const clean = Number(qty.toFixed(2));
    return `${clean} doz`;
  }
  const clean = Number(qty.toFixed(2));
  return `${clean} bunch`;
}

export function calculateLineTotal(pricePerUnit: number, qty: number): number {
  if (!Number.isFinite(pricePerUnit) || !Number.isFinite(qty) || pricePerUnit < 0 || qty <= 0) {
    return 0;
  }
  return Math.round(pricePerUnit * qty);
}

export function calculateCartTotals(
  cartItems: CartItem[],
  deliveryFee: number,
  freeDeliveryAbove: number,
  isUrgent = false,
  urgentDeliveryFee = 0
): { items: OrderItem[]; subtotal: number; deliveryFee: number; urgentFee: number; total: number } {
  const items: OrderItem[] = cartItems
    .filter((c) => c.qty > 0 && c.product.pricePerUnit > 0)
    .map((c) => ({
      productId: c.product.id,
      nameEn: c.product.nameEn,
      nameUr: c.product.nameUr,
      unit: c.product.unit,
      qty: Number(c.qty.toFixed(3)),
      pricePerUnit: c.product.pricePerUnit,
      lineTotal: calculateLineTotal(c.product.pricePerUnit, c.qty),
    }));

  const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
  // Urgent delivery charges the urgent fee directly instead of stacking standard + urgent fees together.
  const appliedDeliveryFee =
    subtotal === 0 || isUrgent
      ? 0
      : freeDeliveryAbove > 0 && subtotal >= freeDeliveryAbove
      ? 0
      : Math.max(0, deliveryFee);
  const appliedUrgentFee = subtotal === 0 || !isUrgent ? 0 : Math.max(0, urgentDeliveryFee);
  return {
    items,
    subtotal,
    deliveryFee: appliedDeliveryFee,
    urgentFee: appliedUrgentFee,
    total: subtotal + appliedDeliveryFee + appliedUrgentFee,
  };
}

export interface MandiShoppingRow {
  productId: string;
  nameEn: string;
  nameUr: string;
  unit: 'kg' | 'dozen' | 'bunch';
  totalQty: number;
  orderCount: number;
}

export function aggregateMandiShoppingList(orders: Pick<Order, 'items' | 'status'>[]): MandiShoppingRow[] {
  const map = new Map<string, MandiShoppingRow>();
  for (const order of orders) {
    if (order.status === 'cancelled' || order.status === 'failed') continue;
    const seenInOrder = new Set<string>();
    for (const item of order.items) {
      const existing = map.get(item.productId);
      if (existing) {
        existing.totalQty = Number((existing.totalQty + item.qty).toFixed(3));
        if (!seenInOrder.has(item.productId)) {
          existing.orderCount += 1;
          seenInOrder.add(item.productId);
        }
      } else {
        map.set(item.productId, {
          productId: item.productId,
          nameEn: item.nameEn,
          nameUr: item.nameUr,
          unit: item.unit,
          totalQty: Number(item.qty.toFixed(3)),
          orderCount: 1,
        });
        seenInOrder.add(item.productId);
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.totalQty - a.totalQty);
}

export function calculateMandiDailyResult(
  orders: (Pick<Order, 'total'> & Partial<Pick<Order, 'status'>>)[],
  purchases: Pick<Purchase, 'totalAmount' | 'amountPaidNow'>[],
  paymentsToday: Pick<SupplierPayment, 'amount'>[]
): {
  totalSales: number;
  totalMandiCost: number;
  grossProfit: number;
  paidToMandi: number;
  dueToMandi: number;
} {
  const activeOrders = orders.filter((o) => o.status !== 'cancelled' && o.status !== 'failed');
  const totalSales = activeOrders.reduce((s, o) => s + (o.total || 0), 0);
  const totalMandiCost = purchases.reduce((s, p) => s + (p.totalAmount || 0), 0);
  const paidInPurchases = purchases.reduce((s, p) => s + (p.amountPaidNow || 0), 0);
  const extraPayments = paymentsToday.reduce((s, p) => s + (p.amount || 0), 0);
  const paidToMandi = paidInPurchases + extraPayments;
  const dueToMandi = Math.max(0, totalMandiCost - paidToMandi);
  return {
    totalSales,
    totalMandiCost,
    grossProfit: totalSales - totalMandiCost,
    paidToMandi,
    dueToMandi,
  };
}

export function buildDailySummaryPayload(
  dateKey: string,
  orders: (Pick<Order, 'total'> & Partial<Pick<Order, 'status'>>)[],
  purchases: Pick<Purchase, 'totalAmount' | 'amountPaidNow'>[],
  expenses: Pick<Expense, 'amount'>[],
  paymentsToday: Pick<SupplierPayment, 'amount'>[] = []
): Omit<DailySummary, 'id' | 'updatedAt'> {
  const activeOrders = orders.filter((o) => o.status !== 'cancelled' && o.status !== 'failed');
  const mandi = calculateMandiDailyResult(activeOrders, purchases, paymentsToday);
  const totalOtherExpenses = expenses.reduce((s, e) => s + (e.amount || 0), 0);
  return {
    dateKey,
    ordersCount: activeOrders.length,
    totalSales: mandi.totalSales,
    totalMandiPurchases: mandi.totalMandiCost,
    totalMandiPaid: mandi.paidToMandi,
    totalOtherExpenses,
    grossProfit: mandi.grossProfit,
    netProfit: mandi.grossProfit - totalOtherExpenses,
  };
}

export function aggregateSummaryTotals(
  summaries: Pick<
    DailySummary,
    'ordersCount' | 'totalSales' | 'totalMandiPurchases' | 'totalOtherExpenses' | 'grossProfit' | 'netProfit'
  >[]
) {
  return summaries.reduce(
    (acc, s) => ({
      ordersCount: acc.ordersCount + (s.ordersCount || 0),
      totalSales: acc.totalSales + (s.totalSales || 0),
      totalMandiPurchases: acc.totalMandiPurchases + (s.totalMandiPurchases || 0),
      totalOtherExpenses: acc.totalOtherExpenses + (s.totalOtherExpenses || 0),
      grossProfit: acc.grossProfit + (s.grossProfit || 0),
      netProfit: acc.netProfit + (s.netProfit || 0),
    }),
    {
      ordersCount: 0,
      totalSales: 0,
      totalMandiPurchases: 0,
      totalOtherExpenses: 0,
      grossProfit: 0,
      netProfit: 0,
    }
  );
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

const LANDMARK_SEPARATOR_REGEX = /\s*\|\s*Landmark:\s*/i;

export function joinHouseAndLandmark(houseNo: string, landmark?: string): string {
  const cleanHouse = houseNo.trim();
  const cleanLandmark = (landmark ?? '').trim();
  if (!cleanLandmark) return cleanHouse.slice(0, 200);
  const marker = ' | Landmark: ';
  const maxHouseLen = Math.max(40, 200 - marker.length - Math.min(cleanLandmark.length, 95));
  const safeHouse = cleanHouse.slice(0, maxHouseLen).trim();
  const remainingForLandmark = Math.max(0, 200 - safeHouse.length - marker.length);
  const safeLandmark = cleanLandmark.slice(0, remainingForLandmark).trim();
  return safeLandmark ? `${safeHouse}${marker}${safeLandmark}` : safeHouse;
}

export function splitHouseAndLandmark(rawHouseNo: string): { houseAddress: string; landmark: string } {
  const raw = (rawHouseNo ?? '').trim();
  if (!raw) return { houseAddress: '', landmark: '' };
  const match = raw.match(LANDMARK_SEPARATOR_REGEX);
  if (!match || match.index === undefined) {
    return { houseAddress: raw, landmark: '' };
  }
  const houseAddress = raw.slice(0, match.index).trim();
  const landmark = raw.slice(match.index + match[0].length).trim();
  return { houseAddress: houseAddress || raw, landmark };
}

export function isOnlinePaymentMethod(method?: PaymentMethod | string): boolean {
  return method === 'online_on_delivery';
}

export function getPaymentMethodDisplayLabel(method?: PaymentMethod | string): string {
  if (method === 'online_on_delivery') {
    return 'Online Payment on Delivery';
  }
  if (method === 'Credit / Udhaar') {
    return 'Credit / Udhaar';
  }
  return 'Cash on Delivery';
}

export function getDeliverySlotDisplayLabel(slot: DeliverySlot): string {
  if (slot === 'urgent') {
    return 'Urgent (45 – 60 mins)';
  }
  if (slot === 'evening') {
    return 'Evening (3:00 PM – 6:00 PM)';
  }
  return 'Morning (9:00 AM – 1:00 PM)';
}

export interface DeliverySlotSchedule {
  slot: DeliverySlot;
  deliveryDate: string;
  isTomorrow: boolean;
  badgeEn: string | null;
}

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

function formatUtcDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Resolves the scheduled delivery date in Pakistan Standard Time (PKT / UTC+5).
 * - Morning (9:00 AM – 1:00 PM): rolls over to tomorrow at or after 13:00 PKT -> "Tomorrow Morning".
 * - Evening (3:00 PM – 6:00 PM): rolls over to tomorrow at or after 18:00 PKT -> "Tomorrow Evening".
 * - Urgent (45 – 60 mins): never rolls over automatically.
 */
export function resolveDeliverySlotSchedule(
  slot: DeliverySlot,
  now: Date = new Date()
): DeliverySlotSchedule {
  const pktNowMs = now.getTime() + PKT_OFFSET_MS;
  const pktDate = new Date(pktNowMs);
  const pktMinutes = pktDate.getUTCHours() * 60 + pktDate.getUTCMinutes();
  const todayPktKey = formatUtcDateKey(pktNowMs);
  const tomorrowPktKey = formatUtcDateKey(pktNowMs + 24 * 60 * 60 * 1000);

  if (slot === 'morning' && pktMinutes >= 13 * 60) {
    return {
      slot,
      deliveryDate: tomorrowPktKey,
      isTomorrow: true,
      badgeEn: 'Tomorrow Morning',
    };
  }

  if (slot === 'evening' && pktMinutes >= 18 * 60) {
    return {
      slot,
      deliveryDate: tomorrowPktKey,
      isTomorrow: true,
      badgeEn: 'Tomorrow Evening',
    };
  }

  return {
    slot,
    deliveryDate: todayPktKey,
    isTomorrow: false,
    badgeEn: null,
  };
}

export function getActiveOnlinePaymentConfig(settings: BusinessSettings): {
  enabled: boolean;
  mode: OnlinePaymentMode;
  accountName: string;
  accountNumber: string;
  businessName: string;
  qrCode: string;
  tillId: string;
} {
  const enabled = Boolean(settings.onlinePaymentEnabled);
  const mode: OnlinePaymentMode = settings.onlinePaymentMode === 'business' ? 'business' : 'personal';
  const accountName = settings.onlineAccountName?.trim() || '';
  const accountNumber = settings.onlineAccountNumber?.trim() || '';
  const businessName = settings.onlineBusinessName?.trim() || settings.businessNameEn?.trim() || 'Tokra';
  const qrCode = settings.onlineQrCode?.trim() || '';
  const tillId = settings.onlineTillId?.trim() || '';

  return {
    enabled,
    mode,
    accountName,
    accountNumber,
    businessName,
    qrCode,
    tillId,
  };
}

export function buildWhatsAppOrderUrl(
  businessWhatsappRaw: string,
  order: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    houseNo: string;
    deliverySlot: DeliverySlot;
    deliveryDate?: string;
    note: string;
    lat: number | null;
    lng: number | null;
    items: OrderItem[];
    total: number;
    isUrgent?: boolean;
    urgentFee?: number;
    paymentMethod?: PaymentMethod;
    transactionId?: string;
  },
  businessName: string
): string {
  const digits = sanitizePhone(businessWhatsappRaw);
  const paymentLabel = getPaymentMethodDisplayLabel(order.paymentMethod);
  const cleanHouse = order.houseNo.trim();
  const houseDisplay = cleanHouse || (order.lat != null && order.lng != null ? '(GPS Pin Only)' : '-');
  const isUrgent = Boolean(order.isUrgent || order.deliverySlot === 'urgent');
  const lines = [
    `*${businessName} - ${isUrgent ? 'URGENT ' : ''}Order #${order.orderNumber}*`,
    `Address: ${houseDisplay}`,
    `Customer: ${order.customerName} (${order.customerPhone})`,
    `Slot: ${getDeliverySlotDisplayLabel(order.deliverySlot)}`,
  ];
  if (order.deliveryDate?.trim()) {
    lines.push(`Delivery Date: ${order.deliveryDate.trim()}`);
  }
  lines.push(
    `Speed: ${isUrgent ? `URGENT (+${formatRs(order.urgentFee ?? 0)})` : 'Standard'}`,
    '',
    '*Items:*',
    ...order.items.map(
      (i) => `- ${i.nameEn}: ${formatQtyLabel(i.qty, i.unit)} = ${formatRs(i.lineTotal)}`
    ),
    '',
    `*Total: ${formatRs(order.total)}*`,
    `Payment: ${paymentLabel}`
  );
  if (order.lat != null && order.lng != null) {
    lines.push(`Map Pin: ${buildGoogleMapsUrl(order.lat, order.lng)}`);
  }
  if (order.note.trim()) {
    lines.push(`Note: ${order.note.trim()}`);
  }
  const encodedText = encodeURIComponent(lines.join('\n'));
  return digits ? `https://wa.me/${digits}?text=${encodedText}` : `https://wa.me/?text=${encodedText}`;
}

export function buildWhatsAppPaymentReceiptUrl(
  businessWhatsappRaw: string,
  order: {
    id?: string;
    orderNumber: string;
    paymentMethod?: PaymentMethod;
    total: number;
    customerName?: string;
  },
  businessName: string
): string {
  const digits = sanitizePhone(businessWhatsappRaw);
  const paymentLabel = getPaymentMethodDisplayLabel(order.paymentMethod);
  const lines = [
    `*${businessName} - Payment Receipt*`,
    `Order ID: ${order.orderNumber || order.id || ''}`,
    `Payment Type: ${paymentLabel}`,
    `Total Amount: ${formatRs(order.total)}`,
  ];
  if (order.customerName?.trim()) {
    lines.push(`Customer: ${order.customerName.trim()}`);
  }
  lines.push('', 'Please find my payment receipt/screenshot attached.');
  const encodedText = encodeURIComponent(lines.join('\n'));
  return digits ? `https://wa.me/${digits}?text=${encodedText}` : `https://wa.me/?text=${encodedText}`;
}

export function buildWhatsAppContactUrl(businessWhatsappRaw: string): string | null {
  const digits = sanitizePhone(businessWhatsappRaw);
  if (!digits) return null;
  const greeting = 'Hello! I would like to order fresh vegetables and fruits from Tokra.';
  return `https://wa.me/${digits}?text=${encodeURIComponent(greeting)}`;
}

export interface WhatsAppCartOrderParams {
  items: ReadonlyArray<{
    product: Pick<Product, 'id' | 'nameEn' | 'unit' | 'pricePerUnit'>;
    qty: number;
  }>;
  settings: Pick<
    BusinessSettings,
    'businessNameEn' | 'whatsappNumber' | 'standardDeliveryFee' | 'deliveryFee' | 'freeDeliveryAbove' | 'urgentDeliveryFee'
  >;
  deliverySlot?: DeliverySlot;
  customerName?: string;
  customerPhone?: string;
  houseNo?: string;
  landmark?: string;
  lat?: number | null;
  lng?: number | null;
  note?: string;
}

export function buildWhatsAppCartOrderMessage(params: WhatsAppCartOrderParams): string {
  const {
    items,
    settings,
    deliverySlot = 'morning',
    customerName = '',
    customerPhone = '',
    houseNo = '',
    landmark = '',
    lat = null,
    lng = null,
    note = '',
  } = params;

  const businessName = (settings.businessNameEn || 'Tokra').trim() || 'Tokra';
  const isUrgent = deliverySlot === 'urgent';
  const standardFee = Math.max(0, Number(settings.standardDeliveryFee ?? settings.deliveryFee ?? 0));
  const freeAbove = Math.max(0, Number(settings.freeDeliveryAbove ?? 0));
  const urgentFee = Math.max(0, Number(settings.urgentDeliveryFee ?? 100));

  const totals = calculateCartTotals(
    items.map((item) => ({
      product: item.product as Product,
      qty: item.qty,
    })),
    standardFee,
    freeAbove,
    isUrgent,
    urgentFee
  );

  const totalDeliveryCharge = totals.deliveryFee + totals.urgentFee;
  const cleanName = customerName.trim();
  const cleanPhone = customerPhone.trim();
  const combinedAddress = joinHouseAndLandmark(houseNo, landmark).trim();
  const hasGps = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);
  const cleanNote = note.trim();

  const lines: string[] = [
    `*${businessName} — ${isUrgent ? 'URGENT ' : ''}Order*`,
    '',
    '*Items:*',
    ...totals.items.map(
      (i) => `- ${formatProductName(i.nameEn)}: ${formatQtyLabel(i.qty, i.unit)} = ${formatRs(i.lineTotal)}`
    ),
    '',
    `Subtotal: ${formatRs(totals.subtotal)}`,
    `Delivery (${isUrgent ? 'Urgent' : 'Standard'}): ${totalDeliveryCharge === 0 ? 'Free' : formatRs(totalDeliveryCharge)}`,
    `*Grand Total: ${formatRs(totals.total)}*`,
    `Delivery Slot: ${getDeliverySlotDisplayLabel(deliverySlot)}`,
    '',
    `Name: ${cleanName || '___________'}`,
    `Phone: ${cleanPhone || '___________'}`,
  ];

  if (combinedAddress) {
    lines.push(`Address: ${combinedAddress}`);
  }
  if (hasGps) {
    lines.push(`Google Maps Pin: ${buildGoogleMapsUrl(lat as number, lng as number)}`);
  }
  if (!combinedAddress && !hasGps) {
    lines.push('Address / Location: ___________ (or share your WhatsApp location pin)');
  }
  if (cleanNote) {
    lines.push(`Order Notes: ${cleanNote}`);
  }

  return lines.join('\n');
}

export function buildWhatsAppCartOrderUrl(params: WhatsAppCartOrderParams): string | null {
  const digits = sanitizePhone(params.settings.whatsappNumber);
  if (!digits) return null;
  if (!params.items || params.items.length === 0) {
    return buildWhatsAppContactUrl(params.settings.whatsappNumber);
  }
  const message = buildWhatsAppCartOrderMessage(params);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  if (/^[=+@\t\r]/.test(str) || (/^-/.test(str) && !/^-\d+(\.\d+)?$/.test(str))) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function toCsvString(headers: string[], rows: (string | number | boolean)[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\n');
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number | boolean)[][]): void {
  const csv = '\uFEFF' + toCsvString(headers, rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadJson(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function calculateRemainingUdhaar(totalBill: number, paidAmount: number): number {
  const total = Number.isFinite(totalBill) ? Math.max(0, totalBill) : 0;
  const paid = Number.isFinite(paidAmount) ? Math.max(0, paidAmount) : 0;
  return Math.max(0, Math.round(total - paid));
}

export type AnalyticsRangePreset = 'today' | '7d' | '30d' | 'custom_month' | 'custom_date';

export function resolveAnalyticsDateRange(
  preset: AnalyticsRangePreset,
  customMonth?: string,
  customDate?: string,
  now: Date = new Date()
): { startDate: string; endDate: string } {
  const today = getTodayDateKey(now);
  if (preset === 'today') {
    return { startDate: today, endDate: today };
  }
  if (preset === '7d') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return { startDate: getTodayDateKey(start), endDate: today };
  }
  if (preset === '30d') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    return { startDate: getTodayDateKey(start), endDate: today };
  }
  if (preset === 'custom_date' && customDate && /^\d{4}-\d{2}-\d{2}$/.test(customDate)) {
    return { startDate: customDate, endDate: customDate };
  }
  if (preset === 'custom_month' && customMonth && /^\d{4}-\d{2}$/.test(customMonth)) {
    const [yStr, mStr] = customMonth.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    if (year >= 2020 && month >= 1 && month <= 12) {
      const lastDay = new Date(year, month, 0).getDate();
      return {
        startDate: `${yStr}-${mStr}-01`,
        endDate: `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`,
      };
    }
  }
  return { startDate: today, endDate: today };
}

export function buildDateRangeKeys(startDate: string, endDate: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) {
    return [];
  }
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const cursor = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  const keys: string[] = [];
  let guard = 0;
  while (cursor.getTime() <= end.getTime() && guard < 62) {
    const y = cursor.getUTCFullYear();
    const m = String(cursor.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cursor.getUTCDate()).padStart(2, '0');
    keys.push(`${y}-${m}-${d}`);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return keys;
}

export interface AnalyticsChartPoint {
  dateKey: string;
  shortLabel: string;
  ordersCount: number;
  sales: number;
  mandiExpenses: number;
  operatingExpenses: number;
  totalExpenses: number;
  netProfit: number;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function buildAnalyticsChartSeries(
  startDate: string,
  endDate: string,
  days: DailySummary[]
): AnalyticsChartPoint[] {
  const byKey = new Map<string, DailySummary>();
  for (const d of days) byKey.set(d.dateKey, d);
  const keys = buildDateRangeKeys(startDate, endDate);
  const list = keys.length > 0 ? keys : days.map((d) => d.dateKey);

  return list.map((dateKey) => {
    const row = byKey.get(dateKey);
    const sales = Math.round(row?.totalSales ?? 0);
    const mandiExpenses = Math.round(row?.totalMandiPurchases ?? 0);
    const operatingExpenses = Math.round(row?.totalOtherExpenses ?? 0);
    const totalExpenses = mandiExpenses + operatingExpenses;
    const netProfit = sales - totalExpenses;
    const parts = dateKey.split('-');
    const monthIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
    const dayNum = Number(parts[2]);
    const shortLabel = `${dayNum} ${SHORT_MONTHS[monthIdx]}`;
    return {
      dateKey,
      shortLabel,
      ordersCount: row?.ordersCount ?? 0,
      sales,
      mandiExpenses,
      operatingExpenses,
      totalExpenses,
      netProfit,
    };
  });
}

export interface TodayHisabKitabMetrics {
  cashSalesToday: number;
  customerUdhaarToday: number;
  totalCustomerUdhaarDue: number;
  mandiBoughtToday: number;
  paidToSuppliersToday: number;
  supplierRemainingUdhaar: number;
  dailyExpensesToday: number;
}

export function calculateTodayHisabKitab(input: {
  todayKey: string;
  orders: Pick<Order, 'dateKey' | 'status' | 'paymentStatus' | 'total'>[];
  purchases: Pick<Purchase, 'dateKey' | 'totalAmount' | 'amountPaidNow'>[];
  supplierPayments: Pick<SupplierPayment, 'dateKey' | 'amount'>[];
  suppliers: { balance: number }[];
  expenses: Pick<Expense, 'dateKey' | 'amount'>[];
  customerCredits: { dateKey: string; amountDue: number; amountPaid: number; balance: number }[];
}): TodayHisabKitabMetrics {
  const { todayKey, orders, purchases, supplierPayments, suppliers, expenses, customerCredits } = input;

  const todayValidOrders = orders.filter((o) => o.dateKey === todayKey && o.status !== 'cancelled');
  // Aaj Naqad Bika: paid orders today (or delivered cash orders if payment marked paid; fallback to all non-cancelled paid/delivered orders)
  const cashSalesToday = Math.round(
    todayValidOrders
      .filter((o) => o.paymentStatus === 'paid' || o.status === 'delivered')
      .reduce((sum, o) => sum + (Number(o.total) || 0), 0)
  );

  // Aaj Udhaar Diya: customer credit entries recorded today
  const customerUdhaarToday = Math.round(
    customerCredits
      .filter((c) => c.dateKey === todayKey)
      .reduce((sum, c) => sum + Math.max(0, Number(c.balance ?? (c.amountDue - c.amountPaid)) || 0), 0)
  );

  const totalCustomerUdhaarDue = Math.round(
    customerCredits.reduce((sum, c) => sum + Math.max(0, Number(c.balance) || 0), 0)
  );

  // Aaj Maal Liya: today's mandi wholesale purchases
  const todayPurchases = purchases.filter((p) => p.dateKey === todayKey);
  const mandiBoughtToday = Math.round(
    todayPurchases.reduce((sum, p) => sum + Math.max(0, Number(p.totalAmount) || 0), 0)
  );

  // Supplier Ko Diya: paid today on purchases + supplier udhaar payments today
  const paidOnPurchasesToday = todayPurchases.reduce(
    (sum, p) => sum + Math.max(0, Number(p.amountPaidNow) || 0),
    0
  );
  const extraPaymentsToday = supplierPayments
    .filter((sp) => sp.dateKey === todayKey)
    .reduce((sum, sp) => sum + Math.max(0, Number(sp.amount) || 0), 0);
  const paidToSuppliersToday = Math.round(paidOnPurchasesToday + extraPaymentsToday);

  // Supplier Ka Baqi Udhaar: total remaining credit across all suppliers
  const supplierRemainingUdhaar = Math.round(
    suppliers.reduce((sum, s) => sum + Math.max(0, Number(s.balance) || 0), 0)
  );

  // Daily Operating Expenses: today's non-mandi operating expenses
  const dailyExpensesToday = Math.round(
    expenses
      .filter((e) => e.dateKey === todayKey)
      .reduce((sum, e) => sum + Math.max(0, Number(e.amount) || 0), 0)
  );

  return {
    cashSalesToday,
    customerUdhaarToday,
    totalCustomerUdhaarDue,
    mandiBoughtToday,
    paidToSuppliersToday,
    supplierRemainingUdhaar,
    dailyExpensesToday,
  };
}

export interface ReviewSummaryStats {
  averageRating: number;
  totalReviews: number;
}

export function computeReviewSummary(reviews: ReadonlyArray<{ rating: number }>): ReviewSummaryStats {
  const valid = reviews.filter((r) => Number.isFinite(r.rating) && r.rating >= 1 && r.rating <= 5);
  const totalReviews = valid.length;
  if (totalReviews === 0) {
    return { averageRating: 0, totalReviews: 0 };
  }
  const sum = valid.reduce((acc, r) => acc + r.rating, 0);
  const averageRating = Math.round((sum / totalReviews) * 10) / 10;
  return { averageRating, totalReviews };
}

export interface AccountingOverviewInput {
  onlineOrdersTotal: number;
  onlineOrdersCount: number;
  onlinePaidCash: number;
  onlineCreditTotal: number;
  dukaanNaqad: number;
  phadiNaqad: number;
  manualUdhaarSales: number;
  customerUdhaarVasooli: number;
  customerUdhaarRemaining: number;
  mandiPurchasesTotal: number;
  mandiCashPaid: number;
  supplierPaymentsPaid: number;
  supplierRemainingUdhaar: number;
  dailyExpensesTotal: number;
  fixedStaffSalariesPaid: number;
  refundsTotal?: number;
  cashRefundsTotal?: number;
  ownerDrawingsPaid: number;
  profitSharePayoutsPaid: number;
  capitalReceivedInPeriod: number;
  loanRepaymentsInPeriod: number;
  bankTransfersInPeriod?: number;
  peshgiAdvancesInPeriod?: number;
  investmentFundBalance?: number;
  allahFundBalance?: number;
  ownerPersonalProfitBalance?: number;
  totalOwnCapitalAllTime: number;
  totalBorrowedLoansAllTime: number;
  totalLoansRepaidAllTime: number;
  remainingLoansPayableAllTime: number;
  partner1Config?: { name: string; active: boolean; sharePercent: number; peshgi?: number };
  partner2Config?: { name: string; active: boolean; sharePercent: number; peshgi?: number };
  ownerPeshgi?: number;
  profitShareMembers: ReadonlyArray<{
    id: string;
    personName: string;
    role: 'staff' | 'partner' | 'owner';
    sharePercent: number;
    paidInPeriod: number;
  }>;
}

export function getNextDateKey(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return getTodayDateKey();
  const [y, m, d] = dateKey.split('-').map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(next.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

/**
 * Computes the exact 100% 5-way Friday Hisab Profit Split:
 * - Partner 1 (default 20%, or 0% if inactive)
 * - Partner 2 (default 20%, or 0% if inactive)
 * - Business Investment Fund (10% — 100% owner-controlled)
 * - Allah Fund / Sadqah Amanat (10%)
 * - Me / Bhai Personal Share (40% + any inactive partner's unallocated %)
 * Always sums cleanly to 100% of distributable net profit with zero rounding drift.
 */
export function calculateFridaySplit(input: {
  netProfit: number;
  partner1?: { name?: string; active?: boolean; sharePercent?: number; peshgi?: number };
  partner2?: { name?: string; active?: boolean; sharePercent?: number; peshgi?: number };
  ownerPeshgi?: number;
  ownerQarzRepayment?: number;
}): FridaySplitBreakdown {
  const netProfit = Math.round(Number.isFinite(input.netProfit) ? input.netProfit : 0);
  const distributableProfit = Math.max(0, netProfit);

  const p1Active = input.partner1 ? input.partner1.active !== false : true;
  const p2Active = input.partner2 ? input.partner2.active !== false : true;

  const rawP1Pct = p1Active
    ? Math.min(80, Math.max(0, Number.isFinite(input.partner1?.sharePercent) ? Number(input.partner1!.sharePercent) : 20))
    : 0;
  const rawP2Pct = p2Active
    ? Math.min(
        Math.max(0, 80 - rawP1Pct),
        Math.max(0, Number.isFinite(input.partner2?.sharePercent) ? Number(input.partner2!.sharePercent) : 20)
      )
    : 0;

  const investmentFundPercent = 10;
  const allahFundPercent = 10;
  const ownerPercent = Math.max(0, Math.round((100 - rawP1Pct - rawP2Pct - investmentFundPercent - allahFundPercent) * 100) / 100);

  // Floor every percentage slice so sum never exceeds distributableProfit, then
  // assign any Rs 1-3 rounding residual to Owner (or Business Reserve if Owner % is 0)
  // so sum(all_splits) === distributableProfit to the exact rupee.
  const partner1Gross = Math.floor((distributableProfit * rawP1Pct) / 100);
  const partner2Gross = Math.floor((distributableProfit * rawP2Pct) / 100);
  let investmentFundShare = Math.floor((distributableProfit * investmentFundPercent) / 100);
  const allahFundShare = Math.floor((distributableProfit * allahFundPercent) / 100);
  const residual = Math.max(
    0,
    distributableProfit - partner1Gross - partner2Gross - investmentFundShare - allahFundShare
  );
  let ownerGross = 0;
  if (ownerPercent > 0) {
    ownerGross = residual;
  } else {
    investmentFundShare += residual;
  }

  const partner1Peshgi = Math.max(0, Math.round(Number(input.partner1?.peshgi) || 0));
  const partner2Peshgi = Math.max(0, Math.round(Number(input.partner2?.peshgi) || 0));
  const ownerPeshgi = Math.max(0, Math.round(Number(input.ownerPeshgi) || 0));
  const ownerQarzRepayment = Math.max(0, Math.round(Number(input.ownerQarzRepayment) || 0));

  const partner1NetPayable = Math.max(0, partner1Gross - partner1Peshgi);
  const partner1CarryForward = Math.max(0, partner1Peshgi - partner1Gross);
  const partner2NetPayable = Math.max(0, partner2Gross - partner2Peshgi);
  const partner2CarryForward = Math.max(0, partner2Peshgi - partner2Gross);

  return {
    netProfit,
    distributableProfit,
    partner1Name: input.partner1?.name?.trim() || 'Salman',
    partner1Active: p1Active,
    partner1Percent: rawP1Pct,
    partner1Gross,
    partner1Peshgi,
    partner1NetPayable,
    partner1CarryForward,
    partner2Name: input.partner2?.name?.trim() || 'Hafiz Akraam',
    partner2Active: p2Active,
    partner2Percent: rawP2Pct,
    partner2Gross,
    partner2Peshgi,
    partner2NetPayable,
    partner2CarryForward,
    investmentFundPercent,
    investmentFundShare,
    allahFundPercent,
    allahFundShare,
    ownerPercent,
    ownerGross,
    ownerPeshgi,
    ownerQarzRepayment,
    ownerNetAvailable: ownerGross - ownerPeshgi - ownerQarzRepayment,
  };
}

/**
 * Splits Friday's new Investment Bucket addition (10% Investment Fund + unwithdrawn Owner profit)
 * cleanly out of Daily Cash Flow: shifts first from Daily Cash Flow Bank Balance,
 * then any remainder from Galla Cash in Hand so Total Bank Balance & Galla stay 100% synced.
 */
export function calculateFridayCashFlowTransfer(input: {
  totalNewInvestmentAddition: number;
  cashFlowBankBalance: number;
  gallaCashInHand: number;
}): {
  transferredFromBank: number;
  transferredFromGalla: number;
  gallaShortfall: number;
} {
  const needed = Math.max(0, Math.round(Number(input.totalNewInvestmentAddition) || 0));
  const availableBank = Math.max(0, Math.round(Number(input.cashFlowBankBalance) || 0));
  const availableGalla = Math.max(0, Math.round(Number(input.gallaCashInHand) || 0));

  const transferredFromBank = Math.min(needed, availableBank);
  const transferredFromGalla = Math.max(0, needed - transferredFromBank);
  const gallaShortfall = Math.max(0, transferredFromGalla - availableGalla);

  return {
    transferredFromBank,
    transferredFromGalla,
    gallaShortfall,
  };
}

export interface LiveWalletCalculationInput {
  todayDateKey: string;
  investmentBucketBalance: number;
  businessReserveFundBalance?: number;
  allahFundBalance: number;
  lenaHaiCustomerUdhaar: number;
  denaHaiSupplierUdhaar: number;
  denaHaiOwnerQarz: number;
  // All-time Cash (Galla) flows
  cashOrdersCollected: number;
  cashChannelSales: number;
  cashVasooli: number;
  cashCapitalIn?: number;
  cashOwnerLoansIn?: number;
  cashMandiPaid: number;
  cashSupplierPayments: number;
  cashExpenses: number;
  cashStaffSalaries: number;
  cashPeshgi: number;
  cashPartnerAndOwnerPayouts: number;
  cashCapitalOut?: number;
  cashPartnerWithdrawals?: number;
  cashOwnerLoanRepayments?: number;
  bankTransfersFromGalla: number;
  fridayTransferredFromGalla: number;
  sadqahGivenCash?: number;
  // All-time Business Bank flows (2-channel Cash / Bank only)
  onlineBankOrdersCollected: number;
  bankChannelSales: number;
  bankVasooli: number;
  bankCapitalIn?: number;
  bankOwnerLoansIn?: number;
  bankMandiPaid: number;
  bankSupplierPayments: number;
  bankExpenses: number;
  bankStaffSalaries: number;
  bankPeshgi: number;
  bankPartnerAndOwnerPayouts?: number;
  bankCapitalOut?: number;
  bankPartnerWithdrawals?: number;
  bankOwnerLoanRepayments?: number;
  fridayTransferredFromBank: number;
  sadqahGivenBank?: number;
  // Today's visibility strip
  todayBankIn: number;
  todayBankOut: number;
  todayGallaIn: number;
  todayGallaOut: number;
}

/**
 * Clean 2-Account Business Wallet calculator (Cash in Hand + Bank Balance + 10% Business Reserve Fund):
 * - Cash in Hand (Galla) tracks every Cash In and Cash Out with zero double-counting.
 * - Bank Balance tracks Investment Bucket + Daily Cash Flow Bank movements (no JazzCash/Easypaisa).
 * - Bank Deposit (Cash -> Bank) moves money cleanly from Cash to Bank without counting as an expense.
 * - Reinvested profit never double-counts into Cash or Bank because the money is already in business accounts.
 */
export function calculateLiveWalletSnapshot(input: LiveWalletCalculationInput): {
  gallaCashInHand: number;
  totalBankBalance: number;
  investmentBucketBalance: number;
  cashFlowBankBalance: number;
  businessReserveFundBalance: number;
  lenaHaiCustomerUdhaar: number;
  denaHaiSupplierUdhaar: number;
  denaHaiOwnerQarz: number;
  denaHaiTotal: number;
  allahFundBalance: number;
  todayDateKey: string;
  todayBankIn: number;
  todayBankOut: number;
  todayGallaIn: number;
  todayGallaOut: number;
} {
  const n = (v: number | undefined) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0);

  const investmentBucketBalance = n(input.investmentBucketBalance);
  const businessReserveFundBalance = n(input.businessReserveFundBalance ?? input.investmentBucketBalance);

  const cashFlowBankIn =
    n(input.bankTransfersFromGalla) +
    n(input.onlineBankOrdersCollected) +
    n(input.bankChannelSales) +
    n(input.bankVasooli) +
    n(input.bankCapitalIn) +
    n(input.bankOwnerLoansIn);
  const cashFlowBankOut =
    n(input.bankMandiPaid) +
    n(input.bankSupplierPayments) +
    n(input.bankExpenses) +
    n(input.bankStaffSalaries) +
    n(input.bankPeshgi) +
    n(input.bankPartnerAndOwnerPayouts) +
    n(input.bankCapitalOut) +
    n(input.bankPartnerWithdrawals) +
    n(input.bankOwnerLoanRepayments) +
    n(input.fridayTransferredFromBank) +
    n(input.sadqahGivenBank);
  const cashFlowBankBalance = cashFlowBankIn - cashFlowBankOut;

  const totalBankBalance = investmentBucketBalance + cashFlowBankBalance;

  const gallaIn =
    n(input.cashOrdersCollected) +
    n(input.cashChannelSales) +
    n(input.cashVasooli) +
    n(input.cashCapitalIn) +
    n(input.cashOwnerLoansIn);
  const gallaOut =
    n(input.cashMandiPaid) +
    n(input.cashSupplierPayments) +
    n(input.cashExpenses) +
    n(input.cashStaffSalaries) +
    n(input.cashPeshgi) +
    n(input.cashPartnerAndOwnerPayouts) +
    n(input.cashCapitalOut) +
    n(input.cashPartnerWithdrawals) +
    n(input.cashOwnerLoanRepayments) +
    n(input.bankTransfersFromGalla) +
    n(input.fridayTransferredFromGalla) +
    n(input.sadqahGivenCash);
  const gallaCashInHand = gallaIn - gallaOut;

  const lenaHaiCustomerUdhaar = Math.max(0, n(input.lenaHaiCustomerUdhaar));
  const denaHaiSupplierUdhaar = Math.max(0, n(input.denaHaiSupplierUdhaar));
  const denaHaiOwnerQarz = Math.max(0, n(input.denaHaiOwnerQarz));

  return {
    gallaCashInHand,
    totalBankBalance,
    investmentBucketBalance,
    cashFlowBankBalance,
    businessReserveFundBalance,
    lenaHaiCustomerUdhaar,
    denaHaiSupplierUdhaar,
    denaHaiOwnerQarz,
    denaHaiTotal: denaHaiSupplierUdhaar + denaHaiOwnerQarz,
    allahFundBalance: n(input.allahFundBalance),
    todayDateKey: input.todayDateKey,
    todayBankIn: Math.max(0, n(input.todayBankIn)),
    todayBankOut: Math.max(0, n(input.todayBankOut)),
    todayGallaIn: Math.max(0, n(input.todayGallaIn)),
    todayGallaOut: Math.max(0, n(input.todayGallaOut)),
  };
}

export function calculateTijoriSummary(input: {
  investmentEntries: ReadonlyArray<Pick<InvestmentFundEntry, 'entryType' | 'amount'> & { settlementId?: string }>;
  allahEntries: ReadonlyArray<Pick<AllahFundEntry, 'entryType' | 'amount'>>;
  capitalLoans: ReadonlyArray<Pick<CapitalLoan, 'entryType' | 'amount' | 'repaidAmount'>>;
  capitalRepayments: ReadonlyArray<Pick<CapitalRepayment, 'amount' | 'fundingSource'>>;
  settlements: ReadonlyArray<{ ownerNetAvailable: number; ownerDepositedToFund: number }>;
}): TijoriSummary {
  let totalOwnInvestment = 0;
  let totalProfitDeposits = 0;
  let manualProfitDeposits = 0;
  let totalFridayInvestmentAllocations = 0;
  let totalInvestmentWithdrawals = 0;
  let totalCapitalPurchases = 0;

  for (const e of input.investmentEntries) {
    const amt = Math.max(0, Math.round(Number(e.amount) || 0));
    if (e.entryType === 'own_investment') totalOwnInvestment += amt;
    else if (e.entryType === 'profit_deposit') {
      totalProfitDeposits += amt;
      if (!e.settlementId) {
        manualProfitDeposits += amt;
      }
    } else if (e.entryType === 'friday_allocation') totalFridayInvestmentAllocations += amt;
    else if (e.entryType === 'investment_purchase') {
      totalCapitalPurchases += amt;
      totalInvestmentWithdrawals += amt;
    } else if (e.entryType === 'withdrawal') {
      totalCapitalPurchases += amt;
      totalInvestmentWithdrawals += amt;
    }
  }

  // Seamlessly carry over any legacy own_capital entries from capital_loans
  let totalLoansBorrowed = 0;
  let totalLoansRepaid = 0;
  let remainingLoansPayable = 0;
  for (const l of input.capitalLoans) {
    const amt = Math.max(0, Math.round(Number(l.amount) || 0));
    const rep = Math.max(0, Math.round(Number(l.repaidAmount) || 0));
    if (l.entryType === 'borrowed_loan') {
      totalLoansBorrowed += amt;
      totalLoansRepaid += rep;
      remainingLoansPayable += Math.max(0, amt - rep);
    } else {
      totalOwnInvestment += Math.max(0, amt - rep);
    }
  }

  let repaidFromOwnerProfit = 0;
  let repaidFromInvestmentFund = 0;
  for (const r of input.capitalRepayments) {
    const amt = Math.max(0, Math.round(Number(r.amount) || 0));
    if (r.fundingSource === 'owner_profit') repaidFromOwnerProfit += amt;
    else if (r.fundingSource === 'investment_fund') repaidFromInvestmentFund += amt;
  }

  const investmentFundBalance =
    totalOwnInvestment +
    totalProfitDeposits +
    totalFridayInvestmentAllocations -
    totalCapitalPurchases -
    repaidFromInvestmentFund;

  let totalAllahAllocated = 0;
  let totalSadqahGiven = 0;
  for (const a of input.allahEntries) {
    const amt = Math.max(0, Math.round(Number(a.amount) || 0));
    if (a.entryType === 'friday_allocation') totalAllahAllocated += amt;
    else if (a.entryType === 'sadqah_given') totalSadqahGiven += amt;
  }
  const allahFundBalance = totalAllahAllocated - totalSadqahGiven;

  let ownerSettledPersonalProfit = 0;
  for (const s of input.settlements) {
    const netAvail = Math.round(Number(s.ownerNetAvailable) || 0);
    const deposited = Math.max(0, Math.round(Number(s.ownerDepositedToFund) || 0));
    ownerSettledPersonalProfit += Math.max(0, netAvail - deposited);
  }
  const ownerPersonalProfitBalance =
    ownerSettledPersonalProfit - manualProfitDeposits - repaidFromOwnerProfit;

  return {
    investmentFundBalance,
    totalOwnInvestment,
    totalProfitDeposits,
    totalFridayInvestmentAllocations,
    totalInvestmentWithdrawals,
    totalCapitalPurchases,
    ownerPersonalProfitBalance,
    allahFundBalance,
    totalAllahAllocated,
    totalSadqahGiven,
    totalLoansBorrowed,
    totalLoansRepaid,
    remainingLoansPayable,
  };
}

export function calculateSalesProfitOverview(input: AccountingOverviewInput) {
  const n = (v: number | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

  const onlineOrdersTotal = Math.round(n(input.onlineOrdersTotal));
  const onlineOrdersCount = Math.max(0, Math.round(n(input.onlineOrdersCount)));
  const onlinePaidCash = Math.round(n(input.onlinePaidCash));
  const onlineCreditTotal = Math.round(n(input.onlineCreditTotal));
  const dukaanNaqad = Math.round(n(input.dukaanNaqad));
  const phadiNaqad = Math.round(n(input.phadiNaqad));
  const manualUdhaarSales = Math.round(n(input.manualUdhaarSales));

  // Total Combined Sales = Online Orders + Dukaan Naqad + Phadi Naqad + Manual New Customer Udhaar (excludes auto-linked online credit orders so never double-counted)
  const totalCombinedSales = onlineOrdersTotal + dukaanNaqad + phadiNaqad + manualUdhaarSales;

  const customerUdhaarVasooli = Math.round(n(input.customerUdhaarVasooli));
  const customerUdhaarRemaining = Math.max(0, Math.round(n(input.customerUdhaarRemaining)));
  const mandiPurchasesTotal = Math.round(n(input.mandiPurchasesTotal));
  const mandiCashPaid = Math.round(n(input.mandiCashPaid));
  const supplierPaymentsPaid = Math.round(n(input.supplierPaymentsPaid));
  const supplierRemainingUdhaar = Math.max(0, Math.round(n(input.supplierRemainingUdhaar)));

  const dailyExpensesTotal = Math.round(n(input.dailyExpensesTotal));
  const fixedStaffSalariesPaid = Math.round(n(input.fixedStaffSalariesPaid));
  const refundsTotal = Math.max(0, Math.round(n(input.refundsTotal)));
  const cashRefundsTotal = Math.max(0, Math.round(n(input.cashRefundsTotal)));

  // Strictly Operating Expenses = Daily Expenses + Fixed Staff Salaries
  // (Excludes Supplier Udhaar Payments, Owner Drawings, Partner Advances/Shares, Bank Transfers, Capital, and Sadqah)
  const totalOperatingExpenses = dailyExpensesTotal + fixedStaffSalariesPaid;

  // Weekly Net Profit (Zero-Inventory Mandi Model) = Total Weekly Sales - (Mandi Purchases + Operating Expenses + Customer Refunds)
  const grossProfit = totalCombinedSales - mandiPurchasesTotal;
  const netBusinessProfit = totalCombinedSales - mandiPurchasesTotal - totalOperatingExpenses - refundsTotal;

  const ownerDrawingsPaid = Math.round(n(input.ownerDrawingsPaid));
  const profitSharePayoutsPaid = Math.round(n(input.profitSharePayoutsPaid));
  const capitalReceivedInPeriod = Math.round(n(input.capitalReceivedInPeriod));
  const loanRepaymentsInPeriod = Math.round(n(input.loanRepaymentsInPeriod));
  const bankTransfersInPeriod = Math.round(n(input.bankTransfersInPeriod));
  const peshgiAdvancesInPeriod = Math.round(n(input.peshgiAdvancesInPeriod));

  // Exact Physical Galla Check (Cash in Hand after bank transfers, daily expenses, cash refunds, and mid-week advances)
  const cashIn =
    capitalReceivedInPeriod +
    onlinePaidCash +
    dukaanNaqad +
    phadiNaqad +
    customerUdhaarVasooli;
  const cashOut =
    mandiCashPaid +
    supplierPaymentsPaid +
    dailyExpensesTotal +
    fixedStaffSalariesPaid +
    cashRefundsTotal +
    bankTransfersInPeriod +
    peshgiAdvancesInPeriod +
    ownerDrawingsPaid +
    profitSharePayoutsPaid +
    loanRepaymentsInPeriod;
  const gallaCashInHand = cashIn - cashOut;

  const investmentFundBalance = Math.round(n(input.investmentFundBalance));
  const allahFundBalance = Math.round(n(input.allahFundBalance));
  const ownerPersonalProfitBalance = Math.round(n(input.ownerPersonalProfitBalance));

  const totalOwnCapitalAllTime = Math.round(n(input.totalOwnCapitalAllTime));
  const totalBorrowedLoansAllTime = Math.round(n(input.totalBorrowedLoansAllTime));
  const totalCapitalAndLoansAllTime = totalOwnCapitalAllTime + totalBorrowedLoansAllTime;
  const totalLoansRepaidAllTime = Math.round(n(input.totalLoansRepaidAllTime));
  const remainingLoansPayableAllTime = Math.max(0, Math.round(n(input.remainingLoansPayableAllTime)));

  const distributableProfit = Math.max(0, netBusinessProfit);
  const partnerShareSplits = input.profitShareMembers
    .filter((m) => Number.isFinite(m.sharePercent) && m.sharePercent > 0)
    .map((m) => {
      const sharePercent = Math.min(100, Math.max(0, m.sharePercent));
      const entitledShare = Math.round((distributableProfit * sharePercent) / 100);
      const paidInPeriod = Math.round(Math.max(0, n(m.paidInPeriod)));
      const remainingPayable = Math.max(0, entitledShare - paidInPeriod);
      return {
        personId: m.id,
        personName: m.personName,
        role: m.role,
        sharePercent,
        entitledShare,
        paidInPeriod,
        remainingPayable,
      };
    });

  const fridaySplitPreview = calculateFridaySplit({
    netProfit: netBusinessProfit,
    partner1: input.partner1Config,
    partner2: input.partner2Config,
    ownerPeshgi: input.ownerPeshgi,
  });

  return {
    onlineOrdersCount,
    onlineOrdersTotal,
    onlinePaidCash,
    onlineCreditTotal,
    dukaanNaqad,
    phadiNaqad,
    manualUdhaarSales,
    totalCombinedSales,
    customerUdhaarVasooli,
    customerUdhaarRemaining,
    mandiPurchasesTotal,
    mandiCashPaid,
    supplierPaymentsPaid,
    supplierRemainingUdhaar,
    dailyExpensesTotal,
    fixedStaffSalariesPaid,
    totalOperatingExpenses,
    refundsTotal,
    grossProfit,
    netBusinessProfit,
    ownerDrawingsPaid,
    profitSharePayoutsPaid,
    capitalReceivedInPeriod,
    loanRepaymentsInPeriod,
    bankTransfersInPeriod,
    peshgiAdvancesInPeriod,
    gallaCashInHand,
    investmentFundBalance,
    allahFundBalance,
    ownerPersonalProfitBalance,
    totalOwnCapitalAllTime,
    totalBorrowedLoansAllTime,
    totalCapitalAndLoansAllTime,
    totalLoansRepaidAllTime,
    remainingLoansPayableAllTime,
    partnerShareSplits,
    fridaySplitPreview,
  };
}

export interface CustomerKhataTimelineItem {
  id: string;
  kind: 'udhaar' | 'vasooli';
  dateKey: string;
  amount: number;
  channel?: string;
  orderId?: string;
  note: string;
}

export interface CustomerKhataGroup {
  customerKey: string;
  customerName: string;
  customerPhone: string;
  totalUdhaar: number;
  totalVasooli: number;
  remainingBalance: number;
  latestDateKey: string;
  creditIds: string[];
  history: CustomerKhataTimelineItem[];
}

export function isWalkInCustomerPhone(phone: string): boolean {
  return /^walkin_/i.test(String(phone || '').trim());
}

export function normalizeCustomerKhataKey(phone: string, name: string): string {
  const trimmed = String(phone || '').trim();
  if (isWalkInCustomerPhone(trimmed)) {
    return `walkin:${trimmed.toLowerCase()}`;
  }
  const normalizedPk = normalizePakistaniPhone(trimmed);
  const digits = (normalizedPk || trimmed).replace(/\D/g, '');
  if (digits.length >= 7) return `phone:${digits}`;
  return `name:${String(name || '').trim().toLowerCase()}`;
}

export function groupCustomerUdhaarKhatas(
  credits: ReadonlyArray<{
    id: string;
    customerName: string;
    customerPhone: string;
    channel?: string;
    orderId?: string;
    amountDue: number;
    amountPaid: number;
    balance: number;
    note: string;
    dateKey: string;
  }>,
  payments: ReadonlyArray<{
    id: string;
    creditId: string;
    customerKey: string;
    customerName: string;
    customerPhone: string;
    amount: number;
    dateKey: string;
    note: string;
  }> = []
): CustomerKhataGroup[] {
  const groups = new Map<string, CustomerKhataGroup>();

  const ensureGroup = (phone: string, name: string): CustomerKhataGroup => {
    const key = normalizeCustomerKhataKey(phone, name);
    let g = groups.get(key);
    if (!g) {
      g = {
        customerKey: key,
        customerName: name.trim() || 'Customer',
        customerPhone: phone.trim(),
        totalUdhaar: 0,
        totalVasooli: 0,
        remainingBalance: 0,
        latestDateKey: '',
        creditIds: [],
        history: [],
      };
      groups.set(key, g);
    } else {
      if (!g.customerPhone && phone.trim()) g.customerPhone = phone.trim();
      if (name.trim() && g.customerName === 'Customer') g.customerName = name.trim();
    }
    return g;
  };

  for (const c of credits) {
    const g = ensureGroup(c.customerPhone, c.customerName);
    const due = Math.max(0, Math.round(Number(c.amountDue) || 0));
    const paid = Math.max(0, Math.round(Number(c.amountPaid) || 0));
    g.totalUdhaar += due;
    g.totalVasooli += paid;
    g.creditIds.push(c.id);
    if (!g.latestDateKey || c.dateKey > g.latestDateKey) {
      g.latestDateKey = c.dateKey;
    }
    g.history.push({
      id: c.id,
      kind: 'udhaar',
      dateKey: c.dateKey,
      amount: due,
      channel: c.channel || (c.orderId ? 'online' : 'offline_dukaan'),
      orderId: c.orderId || '',
      note: c.note || (c.orderId ? 'Online Credit Order' : 'Udhaar'),
    });
  }

  for (const p of payments) {
    const g = ensureGroup(p.customerPhone, p.customerName);
    const amt = Math.max(0, Math.round(Number(p.amount) || 0));
    if (amt <= 0) continue;
    if (!g.latestDateKey || p.dateKey > g.latestDateKey) {
      g.latestDateKey = p.dateKey;
    }
    g.history.push({
      id: p.id,
      kind: 'vasooli',
      dateKey: p.dateKey,
      amount: amt,
      note: p.note || 'Vasooli received',
    });
  }

  return Array.from(groups.values())
    .map((g) => {
      const remainingBalance = Math.max(0, g.totalUdhaar - g.totalVasooli);
      const history = [...g.history].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      return { ...g, remainingBalance, history };
    })
    .sort((a, b) => {
      if ((a.remainingBalance > 0) !== (b.remainingBalance > 0)) {
        return a.remainingBalance > 0 ? -1 : 1;
      }
      if (b.remainingBalance !== a.remainingBalance) {
        return b.remainingBalance - a.remainingBalance;
      }
      return b.latestDateKey.localeCompare(a.latestDateKey);
    });
}

// ============================================================================
// DigiKhata Pakistan Redesign & Pure Analytics Helpers
// ============================================================================

export interface PartyChatLedgerEntry {
  id: string;
  dateKey: string;
  createdAt?: string;
  /** 'gave' = Credit Given / Payment Given to Supplier | 'got' = Payment Received / Stock Received on Credit */
  side: 'gave' | 'got';
  amount: number;
  paymentMode?: PaymentChannel;
  note: string;
  receiptImage: string;
  /**
   * Running balance after this entry:
   * - For Customers: positive = Customer owes Tokra
   * - For Suppliers: negative = Tokra owes supplier, positive = advance paid
   */
  runningBalance: number;
}

export type PartyChatEntry = PartyChatLedgerEntry;

export function buildPartyChatLedger(
  rawEntries: ReadonlyArray<{
    id: string;
    dateKey: string;
    createdAt?: unknown;
    side: 'gave' | 'got';
    amount: number;
    paymentMode?: string;
    note?: string;
    receiptImage?: string;
  }>,
  partyType: 'customer' | 'supplier'
): PartyChatLedgerEntry[] {
  const normalizeMode = (raw?: string): PaymentChannel | undefined => {
    if (!raw) return undefined;
    const v = String(raw).trim().toLowerCase();
    if (v === 'bank' || v === 'online_bank' || v === 'jazzcash' || v === 'easypaisa') return 'bank';
    if (v === 'cash') return 'cash';
    return undefined;
  };

  // Sort chronologically oldest -> newest so running balance flows naturally top-to-bottom like WhatsApp chat
  const sorted = [...(rawEntries || [])]
    .filter((e) => Number(e.amount) > 0)
    .sort((a, b) => {
      const cmp = a.dateKey.localeCompare(b.dateKey);
      if (cmp !== 0) return cmp;
      const ca = typeof a.createdAt === 'string' ? a.createdAt : '';
      const cb = typeof b.createdAt === 'string' ? b.createdAt : '';
      if (ca && cb && ca !== cb) return ca.localeCompare(cb);
      return a.id.localeCompare(b.id);
    });

  let running = 0;
  return sorted.map((entry) => {
    const amt = Math.round(Number(entry.amount) || 0);
    // Customer: Maine Diye ('gave') => +amt (customer owes more); Maine Liye ('got') => -amt (vasooli)
    // Supplier: Maal Liya on udhaar ('got') => -amt (Tokra owes more); Maine Diye ('gave') => +amt (payment reduces debt)
    if (partyType === 'customer' || partyType === 'supplier') {
      running += entry.side === 'gave' ? amt : -amt;
    }
    return {
      id: entry.id,
      dateKey: entry.dateKey,
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : undefined,
      side: entry.side,
      amount: amt,
      paymentMode: normalizeMode(entry.paymentMode),
      note: entry.note || '',
      receiptImage: entry.receiptImage || '',
      runningBalance: running,
    };
  });
}

/**
 * Ageing check for "Purana Udhaar (15+ Days)" filter based on oldest pending transaction dateKey.
 */
export function daysBetweenDateKeys(olderDateKey: string, newerDateKey: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(olderDateKey) || !/^\d{4}-\d{2}-\d{2}$/.test(newerDateKey)) {
    return 0;
  }
  const t1 = Date.parse(`${olderDateKey}T00:00:00Z`);
  const t2 = Date.parse(`${newerDateKey}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 0;
  return Math.floor((t2 - t1) / 86_400_000);
}

export function isPuranaUdhaar(
  oldestPendingDateKey: string,
  todayKey: string,
  thresholdDays = 15
): boolean {
  if (!oldestPendingDateKey) return false;
  return daysBetweenDateKeys(oldestPendingDateKey, todayKey) >= thresholdDays;
}

/**
 * Builds a polite 1-tap WhatsApp reminder URL (https://wa.me/<phone>?text=...) for Parties.
 */
export function buildWhatsAppUdhaarReminderUrl(params: {
  phone: string;
  customerName: string;
  pendingAmount: number;
  businessName?: string;
}): string {
  const rawDigits = String(params.phone || '').replace(/\D/g, '');
  let waPhone = rawDigits;
  if (waPhone.startsWith('0') && waPhone.length === 11) {
    waPhone = `92${waPhone.slice(1)}`;
  } else if (waPhone.length === 10 && waPhone.startsWith('3')) {
    waPhone = `92${waPhone}`;
  }

  const biz = (params.businessName || 'Tokra').trim() || 'Tokra';
  const name = (params.customerName || 'Valued Customer').trim();
  const amt = Math.max(0, Math.round(Math.abs(params.pendingAmount)));
  const formattedAmt = `Rs ${amt.toLocaleString('en-PK')}`;

  const text = `Hello ${name},\nFriendly reminder from ${biz}: your pending balance is ${formattedAmt}. Please clear it at your earliest convenience. Thank you!`;

  return `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`;
}

/**
 * Computes Friday-to-Friday week range containing the given dateKey (default Today).
 */
export function resolveFridayWeekRange(todayKey: string): { start: string; end: string } {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(todayKey)
    ? new Date(`${todayKey}T12:00:00Z`)
    : new Date();
  const dow = base.getUTCDay(); // 0=Sun, ..., 5=Fri, 6=Sat
  const daysSinceFriday = (dow - 5 + 7) % 7;
  const friStart = new Date(base.getTime() - daysSinceFriday * 86_400_000);
  return {
    start: friStart.toISOString().slice(0, 10),
    end: base.toISOString().slice(0, 10),
  };
}

export interface StaffEarnedSummary {
  effectiveDays: number;
  presentDays: number;
  halfDays: number;
  earnedSalary: number;
  totalPeshgi: number;
  salaryAlreadyPaid: number;
  netPayable: number;
}

/**
 * Staff Book calculation:
 * - Daily staff: effectiveDays * salaryRate
 * - Weekly staff: effectiveDays > 0 ? Math.round((salaryRate / 7) * effectiveDays) : salaryRate
 * - Monthly staff: effectiveDays > 0 ? Math.round((salaryRate / 30) * effectiveDays) : salaryRate
 * - Net Payable = Earned Salary - Open Peshgi - Salary Already Paid
 */
export function calculateStaffEarnedSummary(input: {
  payCycle?: 'daily' | 'weekly' | 'monthly';
  salaryRate: number;
  presentDays: number;
  halfDays: number;
  totalPeshgiTaken: number;
  salaryAlreadyPaid?: number;
}): StaffEarnedSummary {
  const rate = Math.max(0, Number(input.salaryRate) || 0);
  const presentDays = Math.max(0, Math.round(Number(input.presentDays) || 0));
  const halfDays = Math.max(0, Math.round(Number(input.halfDays) || 0));
  const effectiveDays = presentDays + halfDays * 0.5;
  const cycle = input.payCycle || 'monthly';

  let earnedSalary = 0;
  if (cycle === 'daily') {
    earnedSalary = Math.round(rate * effectiveDays);
  } else if (cycle === 'weekly') {
    earnedSalary = effectiveDays > 0 ? Math.round((rate / 7) * effectiveDays) : 0;
  } else {
    earnedSalary = effectiveDays > 0 ? Math.round((rate / 30) * effectiveDays) : 0;
  }

  const totalPeshgi = Math.max(0, Math.round(Number(input.totalPeshgiTaken) || 0));
  const salaryAlreadyPaid = Math.max(0, Math.round(Number(input.salaryAlreadyPaid) || 0));
  const netPayable = earnedSalary - totalPeshgi - salaryAlreadyPaid;

  return {
    effectiveDays,
    presentDays,
    halfDays,
    earnedSalary,
    totalPeshgi,
    salaryAlreadyPaid,
    netPayable,
  };
}

const LEAFY_GREEN_PATTERN =
  /\b(palak|spinach|dhania|dhaniya|coriander|podina|pudina|mint|methi|fenugreek|saag|sarson|salad|lettuce|kale|greens?|leaf|leaves|celery|parsley|chives|spring onion|hara pyaz|sabz)\b/i;

/**
 * Splits order line items into Everyday Vegetables, Fresh Fruits, and Leafy Greens
 * for the Sales & Profit "Sales by Category" breakdown.
 */
export function computeCategorySalesBreakdown(input: {
  orderItemLists: ReadonlyArray<
    ReadonlyArray<{
      productId?: string;
      nameEn?: string;
      unit?: string;
      lineTotal: number;
    }>
  >;
  products: ReadonlyArray<{
    id: string;
    nameEn: string;
    category: string;
    unit?: string;
  }>;
}): CategorySalesRow[] {
  const byId = new Map<string, { category: string; unit?: string; nameEn: string }>();
  const byName = new Map<string, { category: string; unit?: string; nameEn: string }>();
  for (const p of input.products) {
    if (p.id) byId.set(p.id, { category: p.category, unit: p.unit, nameEn: p.nameEn });
    const norm = String(p.nameEn || '').trim().toLowerCase();
    if (norm) byName.set(norm, { category: p.category, unit: p.unit, nameEn: p.nameEn });
  }

  let vegSales = 0;
  let fruitSales = 0;
  let leafySales = 0;

  for (const list of input.orderItemLists) {
    for (const item of list) {
      const amount = Math.max(0, Math.round(Number(item.lineTotal) || 0));
      if (amount <= 0) continue;
      const prod =
        (item.productId ? byId.get(item.productId) : undefined) ??
        byName.get(String(item.nameEn || '').trim().toLowerCase());
      const name = String(item.nameEn || prod?.nameEn || '');
      const unit = String(item.unit || prod?.unit || '').toLowerCase();
      const category = String(prod?.category || '').toLowerCase();

      if (category === 'fruit') {
        fruitSales += amount;
      } else if (unit === 'bunch' || LEAFY_GREEN_PATTERN.test(name)) {
        leafySales += amount;
      } else {
        vegSales += amount;
      }
    }
  }

  const total = vegSales + fruitSales + leafySales;
  const pct = (val: number) => (total > 0 ? Math.round((val / total) * 1000) / 10 : 0);

  return [
    { category: 'vegetable', label: 'Everyday Vegetables', sales: vegSales, sharePercent: pct(vegSales) },
    { category: 'fruit', label: 'Fresh Fruits', sales: fruitSales, sharePercent: pct(fruitSales) },
    { category: 'leafy', label: 'Leafy Greens', sales: leafySales, sharePercent: pct(leafySales) },
  ];
}

/**
 * Item-wise profit breakdown for Sales & Profit Analytics Dashboard.
 * Uses OrderItem costPrice snapshot when available, then average Mandi purchase unit rates;
 * flags items that fall back to estimated COGS ratio.
 */
export function computeItemWiseProfit(input: {
  orderItemLists: ReadonlyArray<
    ReadonlyArray<{
      productId?: string;
      nameEn: string;
      nameUr?: string;
      unit?: string;
      qty?: number;
      quantity?: number;
      pricePerUnit?: number;
      lineTotal: number;
      costPrice?: number;
    }>
  >;
  purchases: ReadonlyArray<{
    productId?: string;
    vegetableName: string;
    kgBought: number;
    ratePerKg?: number;
    totalAmount: number;
  }>;
  fallbackCogsRatio?: number;
}): Array<{
  key: string;
  name: string;
  nameUr: string;
  unitLabel: string;
  quantitySold: number;
  revenue: number;
  cost: number;
  netProfit: number;
  marginPercent: number;
  costSource: 'order_snapshot' | 'mandi_purchase' | 'estimated';
  isEstimatedCost: boolean;
}> {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

  const costByKey = new Map<string, { totalAmt: number; totalQty: number }>();
  for (const p of input.purchases || []) {
    const qty = Number(p.kgBought) || 0;
    const amt = Number(p.totalAmount) || (qty > 0 && Number(p.ratePerKg) > 0 ? qty * Number(p.ratePerKg) : 0);
    if (qty <= 0 || amt <= 0) continue;
    const keys: string[] = [];
    if (p.productId?.trim()) keys.push(`id:${p.productId.trim()}`);
    if (p.vegetableName?.trim()) keys.push(`name:${norm(p.vegetableName)}`);
    for (const k of keys) {
      const prev = costByKey.get(k) || { totalAmt: 0, totalQty: 0 };
      prev.totalAmt += amt;
      prev.totalQty += qty;
      costByKey.set(k, prev);
    }
  }

  const itemMap = new Map<
    string,
    {
      productId: string;
      nameEn: string;
      nameUr: string;
      unit: string;
      qtySold: number;
      revenue: number;
      snapshotCostSum: number;
      snapshotQtySum: number;
    }
  >();

  for (const list of input.orderItemLists || []) {
    for (const it of list || []) {
      const key = it.productId?.trim() ? `id:${it.productId.trim()}` : `name:${norm(it.nameEn || 'item')}`;
      const prev = itemMap.get(key) || {
        productId: it.productId?.trim() || '',
        nameEn: it.nameEn || 'Item',
        nameUr: it.nameUr || '',
        unit: it.unit || 'kg',
        qtySold: 0,
        revenue: 0,
        snapshotCostSum: 0,
        snapshotQtySum: 0,
      };
      const itemQty = Number(it.qty ?? it.quantity ?? 0) || 0;
      prev.qtySold += itemQty;
      prev.revenue += Number(it.lineTotal) || 0;
      if (typeof it.costPrice === 'number' && Number.isFinite(it.costPrice) && it.costPrice > 0 && itemQty > 0) {
        prev.snapshotCostSum += it.costPrice * itemQty;
        prev.snapshotQtySum += itemQty;
      }
      if (!prev.nameUr && it.nameUr) prev.nameUr = it.nameUr;
      itemMap.set(key, prev);
    }
  }

  const ratio =
    typeof input.fallbackCogsRatio === 'number' && Number.isFinite(input.fallbackCogsRatio)
      ? Math.max(0, Math.min(1, input.fallbackCogsRatio))
      : 0.72;

  return Array.from(itemMap.entries())
    .map(([key, row]) => {
      const directCost =
        (row.productId ? costByKey.get(`id:${row.productId}`) : undefined) ||
        costByKey.get(`name:${norm(row.nameEn)}`);

      let cost: number;
      let costSource: 'order_snapshot' | 'mandi_purchase' | 'estimated';
      if (row.snapshotQtySum > 0) {
        const avgSnapRate = row.snapshotCostSum / row.snapshotQtySum;
        cost = Math.round(avgSnapRate * row.qtySold);
        costSource = 'order_snapshot';
      } else if (directCost && directCost.totalQty > 0) {
        const avgRate = directCost.totalAmt / directCost.totalQty;
        cost = Math.round(avgRate * row.qtySold);
        costSource = 'mandi_purchase';
      } else {
        cost = Math.round(row.revenue * ratio);
        costSource = 'estimated';
      }

      const revenue = Math.round(row.revenue);
      const netProfit = revenue - cost;
      const marginPercent = revenue > 0 ? Math.round((netProfit / revenue) * 1000) / 10 : 0;

      return {
        key,
        name: row.nameEn,
        nameUr: row.nameUr,
        unitLabel: row.unit,
        quantitySold: Math.round(row.qtySold * 100) / 100,
        revenue,
        cost,
        netProfit,
        marginPercent,
        costSource,
        isEstimatedCost: costSource === 'estimated',
      };
    })
    .sort((a, b) => b.netProfit - a.netProfit);
}

/**
 * 3-Channel comparison (Online Delivery, Offline Shop, Mandi Stall) for Sales & Profit Analytics.
 */
export function computeChannelComparison(input: {
  onlineSales: number;
  offlineShopSales: number;
  mandiStallSales: number;
  totalCogs: number;
  totalOperatingExpenses: number;
}): Array<{
  channel: 'online' | 'offline_shop' | 'mandi_stall';
  label: string;
  sales: number;
  estimatedCogs: number;
  estimatedExpenses: number;
  estimatedNetProfit: number;
  sharePercent: number;
}> {
  const rows: Array<{
    channel: 'online' | 'offline_shop' | 'mandi_stall';
    label: string;
    sales: number;
  }> = [
    {
      channel: 'online',
      label: 'Online Delivery',
      sales: Math.max(0, Math.round(input.onlineSales)),
    },
    {
      channel: 'offline_shop',
      label: 'Offline Shop',
      sales: Math.max(0, Math.round(input.offlineShopSales)),
    },
    {
      channel: 'mandi_stall',
      label: 'Mandi Stall',
      sales: Math.max(0, Math.round(input.mandiStallSales)),
    },
  ];

  const totalSales = rows.reduce((s, r) => s + r.sales, 0);
  const cogsTotal = Math.max(0, Math.round(input.totalCogs));
  const expTotal = Math.max(0, Math.round(input.totalOperatingExpenses));

  return rows.map((r) => {
    const shareRatio = totalSales > 0 ? r.sales / totalSales : 0;
    const estimatedCogs = Math.round(cogsTotal * shareRatio);
    const estimatedExpenses = Math.round(expTotal * shareRatio);
    return {
      ...r,
      estimatedCogs,
      estimatedExpenses,
      estimatedNetProfit: r.sales - estimatedCogs - estimatedExpenses,
      sharePercent: Math.round(shareRatio * 1000) / 10,
    };
  });
}

// ============================================================================
// Investment Capital, Partner Running Carry-Forward Ledger & Owner Qarz Math
// ============================================================================

/**
 * Computes Total Invested Capital, Total Capital Purchases, and per-person capital totals across all
 * capital_transactions ('in' = Fresh Investment, 'reinvest' = Reinvested Profit, 'purchase' = Buy/Spend from Investment, 'out' = Capital Withdrawal).
 */
export function computeCapitalSummary(
  transactions: ReadonlyArray<Pick<CapitalTransaction, 'personId' | 'personName' | 'role' | 'txType' | 'amount'>>
): {
  totalInvestedCapital: number;
  totalCapitalPurchases: number;
  byPerson: PersonCapitalSummary[];
} {
  const byKey = new Map<string, PersonCapitalSummary>();
  let totalCapitalPurchases = 0;

  for (const tx of transactions || []) {
    const amt = Math.max(0, Math.round(Number(tx.amount) || 0));
    if (amt <= 0) continue;

    if (tx.txType === 'purchase') {
      totalCapitalPurchases += amt;
      continue;
    }

    const pid = (tx.personId || '').trim() || `name:${(tx.personName || 'Owner').trim().toLowerCase()}`;
    const pname = (tx.personName || 'Owner').trim() || 'Owner';
    const role: TeamRole = tx.role === 'partner' ? 'partner' : 'owner';

    const existing = byKey.get(pid) ?? {
      personId: pid,
      personName: pname,
      role,
      totalAdded: 0,
      totalReinvested: 0,
      totalWithdrawn: 0,
      netInvestedCapital: 0,
    };

    if (tx.txType === 'in') {
      existing.totalAdded += amt;
      existing.netInvestedCapital += amt;
    } else if (tx.txType === 'reinvest') {
      existing.totalReinvested += amt;
      existing.netInvestedCapital += amt;
    } else if (tx.txType === 'out') {
      existing.totalWithdrawn += amt;
      existing.netInvestedCapital -= amt;
    }
    byKey.set(pid, existing);
  }

  const byPerson = Array.from(byKey.values()).sort((a, b) => {
    if (a.role === 'owner' && b.role !== 'owner') return -1;
    if (b.role === 'owner' && a.role !== 'owner') return 1;
    return b.netInvestedCapital - a.netInvestedCapital;
  });

  const contributedCapital = byPerson.reduce((sum, p) => sum + p.netInvestedCapital, 0);
  const totalInvestedCapital = contributedCapital - totalCapitalPurchases;
  return { totalInvestedCapital, totalCapitalPurchases, byPerson };
}

/**
 * Builds an exact chronological running ledger for a single Owner or Partner account.
 * - 'profit_share' increases balance (+amount)
 * - 'withdrawal', 'reinvest', 'qarz_deduction', 'payout' decrease balance (-amount)
 */
export function buildPartnerRunningLedger(
  entries: ReadonlyArray<PartnerLedgerEntry>
): {
  rows: PartnerRunningLedgerRow[];
  balance: number;
  totalProfitEarned: number;
  totalWithdrawn: number;
  totalReinvested: number;
  totalQarzDeducted: number;
  totalPaidOut: number;
} {
  const sorted = [...(entries || [])]
    .filter((e) => Number(e.amount) > 0)
    .sort((a, b) => {
      const dateCmp = a.dateKey.localeCompare(b.dateKey);
      if (dateCmp !== 0) return dateCmp;
      const ca = typeof a.createdAt === 'string' ? a.createdAt : '';
      const cb = typeof b.createdAt === 'string' ? b.createdAt : '';
      if (ca && cb && ca !== cb) return ca.localeCompare(cb);
      return a.id.localeCompare(b.id);
    });

  let running = 0;
  let totalProfitEarned = 0;
  let totalWithdrawn = 0;
  let totalReinvested = 0;
  let totalQarzDeducted = 0;
  let totalPaidOut = 0;

  const rows: PartnerRunningLedgerRow[] = sorted.map((entry) => {
    const amt = Math.max(0, Math.round(Number(entry.amount) || 0));
    let delta = 0;
    if (entry.entryType === 'profit_share') {
      delta = amt;
      totalProfitEarned += amt;
    } else if (entry.entryType === 'withdrawal') {
      delta = -amt;
      totalWithdrawn += amt;
    } else if (entry.entryType === 'reinvest') {
      delta = -amt;
      totalReinvested += amt;
    } else if (entry.entryType === 'qarz_deduction') {
      delta = -amt;
      totalQarzDeducted += amt;
    } else if (entry.entryType === 'payout') {
      delta = -amt;
      totalPaidOut += amt;
    }
    running += delta;
    return {
      ...entry,
      amount: amt,
      delta,
      runningBalance: running,
    };
  });

  return {
    rows,
    balance: running,
    totalProfitEarned,
    totalWithdrawn,
    totalReinvested,
    totalQarzDeducted,
    totalPaidOut,
  };
}

export interface CarryForwardPartnerInput {
  personId: string;
  personName: string;
  role: 'owner' | 'partner';
  sharePercent: number;
  active: boolean;
  /** Carry-forward balance from prior settlements (negative if overdrawn in previous week, positive if left unpaid). */
  previousCarryForward: number;
  /** Mid-week withdrawals taken in the current open week (positive number). */
  withdrawalsThisWeek: number;
}

export interface CarryForwardPartnerResult {
  personId: string;
  personName: string;
  role: 'owner' | 'partner';
  sharePercent: number;
  active: boolean;
  previousCarryForward: number;
  weeklyProfitShare: number;
  withdrawalsThisWeek: number;
  /** Exact formula: previousCarryForward + weeklyProfitShare - withdrawalsThisWeek */
  netBalanceBeforePayout: number;
  /** Maximum payable this Friday (always >= 0; 0 whenever overdrawn) */
  payableThisWeek: number;
  /** Negative carry-forward balance rolling into next week if overdrawn (<= 0) */
  negativeCarryForward: number;
  /** Owner-only Qarz deduction applied out of positive owner payableThisWeek */
  qarzDeducted: number;
  /** Remaining positive payable after Owner Qarz deduction */
  finalPayableAfterQarz: number;
}

/**
 * Pure Weekly Friday Settlement calculator enforcing:
 * 1. 10% Business Reserve Fund set aside from positive weekly net profit.
 * 2. Remaining profit distributed across active Partners & Owner ("Me").
 * 3. Mandatory Over-Withdrawal Carry-Forward formula:
 *    Net Balance = Previous Carry-Forward + Weekly Profit Share - Withdrawals This Week.
 *    If negative (e.g., -Rs 4,000), Payable = Rs 0 and -Rs 4,000 automatically carries forward to next week.
 * 4. Optional Owner Qarz repayment deducts ONLY from Owner's positive Net Payable — never touching partners or the 10% Reserve Fund.
 */
export function calculatePartnerCarryForwardSettlement(input: {
  weeklyNetProfit: number;
  participants: ReadonlyArray<CarryForwardPartnerInput>;
  reserveFundPercent?: number;
  allahFundPercent?: number;
  ownerQarzPaymentRequested?: number;
  ownerQarzMaxRemaining?: number;
}): {
  weeklyNetProfit: number;
  distributableProfit: number;
  reserveFundAmount: number;
  allahFundAmount: number;
  participants: CarryForwardPartnerResult[];
  ownerQarzApplied: number;
} {
  const weeklyNetProfit = Math.round(Number.isFinite(input.weeklyNetProfit) ? input.weeklyNetProfit : 0);
  const distributableProfit = Math.max(0, weeklyNetProfit);

  const reservePct = Math.max(0, Math.min(50, Number(input.reserveFundPercent ?? 10)));
  const allahPct = Math.max(0, Math.min(50, Number(input.allahFundPercent ?? 10)));

  const reserveFundAmount = Math.round((distributableProfit * reservePct) / 100);
  const allahFundAmount = Math.round((distributableProfit * allahPct) / 100);
  const poolForPeople = Math.max(0, distributableProfit - reserveFundAmount - allahFundAmount);

  // Compute each active partner's share from distributableProfit using their configured %,
  // and give Owner the exact remainder so 100% of profit is accounted for with zero rounding drift.
  let assignedPartnersTotal = 0;
  const activePartners = input.participants.filter((p) => p.role === 'partner' && p.active);
  const partnerShareMap = new Map<string, number>();

  for (const p of activePartners) {
    const pct = Math.max(0, Math.min(100, Number(p.sharePercent) || 0));
    const share = Math.min(Math.max(0, poolForPeople - assignedPartnersTotal), Math.round((distributableProfit * pct) / 100));
    partnerShareMap.set(p.personId, share);
    assignedPartnersTotal += share;
  }

  const ownerShare = Math.max(0, poolForPeople - assignedPartnersTotal);

  const requestedQarz = Math.max(0, Math.round(Number(input.ownerQarzPaymentRequested) || 0));
  const maxQarzLoan =
    input.ownerQarzMaxRemaining !== undefined
      ? Math.max(0, Math.round(Number(input.ownerQarzMaxRemaining) || 0))
      : requestedQarz;

  let ownerQarzApplied = 0;

  const participants: CarryForwardPartnerResult[] = input.participants.map((p) => {
    const prevCarry = Math.round(Number(p.previousCarryForward) || 0);
    const withdrawals = Math.max(0, Math.round(Number(p.withdrawalsThisWeek) || 0));
    const weeklyProfitShare =
      p.role === 'owner'
        ? ownerShare
        : p.active
        ? partnerShareMap.get(p.personId) ?? 0
        : 0;

    const netBalanceBeforePayout = prevCarry + weeklyProfitShare - withdrawals;
    const payableThisWeek = Math.max(0, netBalanceBeforePayout);
    const negativeCarryForward = Math.min(0, netBalanceBeforePayout);

    let qarzDeducted = 0;
    if (p.role === 'owner' && requestedQarz > 0 && payableThisWeek > 0) {
      qarzDeducted = Math.min(requestedQarz, maxQarzLoan, payableThisWeek);
      ownerQarzApplied = qarzDeducted;
    }

    const finalPayableAfterQarz = Math.max(0, payableThisWeek - qarzDeducted);

    return {
      personId: p.personId,
      personName: p.personName,
      role: p.role,
      sharePercent: p.role === 'owner'
        ? Math.max(0, Math.round((100 - reservePct - allahPct - activePartners.reduce((s, x) => s + Math.max(0, x.sharePercent), 0)) * 100) / 100)
        : p.active
        ? Math.max(0, p.sharePercent)
        : 0,
      active: p.active,
      previousCarryForward: prevCarry,
      weeklyProfitShare,
      withdrawalsThisWeek: withdrawals,
      netBalanceBeforePayout,
      payableThisWeek,
      negativeCarryForward,
      qarzDeducted,
      finalPayableAfterQarz,
    };
  });

  return {
    weeklyNetProfit,
    distributableProfit,
    reserveFundAmount,
    allahFundAmount,
    participants,
    ownerQarzApplied,
  };
}

/**
 * Determines whether a profit margin percentage is meaningful to display.
 * Hides extreme negative margin percentages (e.g. -567%) when viewing a single day
 * or very low revenue where bulk mandi purchases distort the ratio — callers show
 * the clean Rs loss/net amount instead.
 */
export function shouldShowMarginPercent(
  sales: number,
  netProfit: number,
  daysCount = 1
): boolean {
  const safeSales = Number(sales || 0);
  const safeProfit = Number(netProfit || 0);
  if (!Number.isFinite(safeSales) || !Number.isFinite(safeProfit) || safeSales <= 0) {
    return false;
  }
  const marginPct = (safeProfit / safeSales) * 100;
  // On 1-day views or low revenue periods (< Rs 5,000), hide negative margin %
  if (safeProfit < 0 && (daysCount <= 1 || safeSales < 5000)) {
    return false;
  }
  // Never display extreme negative margins below -100%
  if (marginPct < -100) {
    return false;
  }
  return true;
}
