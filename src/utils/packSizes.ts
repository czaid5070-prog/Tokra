// Single source of truth for Tokra's 5 product units, pack multipliers, labels, and server/client price math
import type { ProductUnit } from '../types';

export interface PackSizeOption {
  multiplier: number;
  shortLabel: string;
  popupLabel: string;
}

export const ALL_PRODUCT_UNITS: readonly ProductUnit[] = [
  'kg',
  'dozen',
  'bunch',
  'litre',
  'piece',
] as const;

export const PACK_OPTIONS_BY_UNIT: Record<ProductUnit, readonly PackSizeOption[]> = {
  kg: [
    { multiplier: 0.25, shortLabel: '250 g', popupLabel: '250 g (1 pau)' },
    { multiplier: 0.5, shortLabel: '500 g', popupLabel: '500 g (½ kg)' },
    { multiplier: 0.75, shortLabel: '750 g', popupLabel: '750 g (3 pau)' },
    { multiplier: 1, shortLabel: '1 kg', popupLabel: '1 kg' },
    { multiplier: 1.5, shortLabel: '1.5 kg', popupLabel: '1.5 kg' },
    { multiplier: 2, shortLabel: '2 kg', popupLabel: '2 kg' },
    { multiplier: 2.5, shortLabel: '2.5 kg', popupLabel: '2.5 kg' },
    { multiplier: 3, shortLabel: '3 kg', popupLabel: '3 kg' },
    { multiplier: 4, shortLabel: '4 kg', popupLabel: '4 kg' },
    { multiplier: 5, shortLabel: '5 kg', popupLabel: '5 kg' },
    { multiplier: 10, shortLabel: '10 kg', popupLabel: '10 kg' },
  ],
  dozen: [
    { multiplier: 0.5, shortLabel: 'Half dozen', popupLabel: 'Half dozen (6 pcs)' },
    { multiplier: 1, shortLabel: '1 dozen', popupLabel: '1 dozen (12 pcs)' },
    { multiplier: 1.5, shortLabel: '1.5 dozen', popupLabel: '1.5 dozen (18 pcs)' },
    { multiplier: 2, shortLabel: '2 dozen', popupLabel: '2 dozen (24 pcs)' },
    { multiplier: 2.5, shortLabel: '1 Tray', popupLabel: '1 Tray (30 pcs)' },
    { multiplier: 3, shortLabel: '3 dozen', popupLabel: '3 dozen (36 pcs)' },
    { multiplier: 5, shortLabel: '5 dozen', popupLabel: '5 dozen (60 pcs)' },
  ],
  bunch: [
    { multiplier: 1, shortLabel: '1 Bunch', popupLabel: '1 Bunch' },
    { multiplier: 2, shortLabel: '2 Bunches', popupLabel: '2 Bunches' },
    { multiplier: 3, shortLabel: '3 Bunches', popupLabel: '3 Bunches' },
    { multiplier: 4, shortLabel: '4 Bunches', popupLabel: '4 Bunches' },
    { multiplier: 5, shortLabel: '5 Bunches', popupLabel: '5 Bunches' },
  ],
  litre: [
    { multiplier: 0.5, shortLabel: '500 ml', popupLabel: '500 ml (½ L)' },
    { multiplier: 1, shortLabel: '1 Litre', popupLabel: '1 Litre' },
    { multiplier: 1.5, shortLabel: '1.5 Litre', popupLabel: '1.5 Litre' },
    { multiplier: 2, shortLabel: '2 Litre', popupLabel: '2 Litre' },
    { multiplier: 2.5, shortLabel: '2.5 Litre', popupLabel: '2.5 Litre' },
    { multiplier: 3, shortLabel: '3 Litre', popupLabel: '3 Litre' },
    { multiplier: 4, shortLabel: '4 Litre', popupLabel: '4 Litre' },
    { multiplier: 5, shortLabel: '5 Litre', popupLabel: '5 Litre' },
    { multiplier: 10, shortLabel: '10 Litre', popupLabel: '10 Litre' },
  ],
  piece: [
    { multiplier: 1, shortLabel: '1 Piece', popupLabel: '1 Piece' },
    { multiplier: 2, shortLabel: '2 Pieces', popupLabel: '2 Pieces' },
    { multiplier: 3, shortLabel: '3 Pieces', popupLabel: '3 Pieces' },
    { multiplier: 4, shortLabel: '4 Pieces', popupLabel: '4 Pieces' },
    { multiplier: 5, shortLabel: '5 Pieces', popupLabel: '5 Pieces' },
  ],
};

export const MAX_STEPPED_QTY = 50;

export const PACKING_MERGE_NOTE =
  'Fresh produce is weighed together in one clean pack. Need separate packs? Mention in delivery note.';

const BASE_STEP_LADDER_BY_UNIT: Record<ProductUnit, readonly number[]> = {
  kg: [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3],
  litre: [0.5, 1, 1.5, 2, 2.5, 3],
  dozen: [0.5, 1, 1.5, 2, 2.5, 3],
  bunch: [1, 2, 3],
  piece: [1, 2, 3],
};

export function normalizeProductUnit(raw: unknown): ProductUnit {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'dozen' || val === 'doz') return 'dozen';
  if (val === 'bunch' || val === 'bunches' || val === 'gaddi') return 'bunch';
  if (val === 'litre' || val === 'liter' || val === 'litres' || val === 'liters' || val === 'l') {
    return 'litre';
  }
  if (val === 'piece' || val === 'pieces' || val === 'pc' || val === 'pcs') return 'piece';
  return 'kg';
}

export function getPackOptionsForUnit(unit: ProductUnit | string): readonly PackSizeOption[] {
  return PACK_OPTIONS_BY_UNIT[normalizeProductUnit(unit)];
}

export function getDefaultPackOption(unit: ProductUnit | string): PackSizeOption {
  const options = getPackOptionsForUnit(unit);
  return options.find((o) => Math.abs(o.multiplier - 1) < 0.0005) ?? options[0];
}

export function findPackOption(unit: ProductUnit | string, multiplier: number): PackSizeOption | null {
  if (!Number.isFinite(multiplier) || multiplier <= 0) return null;
  const options = getPackOptionsForUnit(unit);
  return options.find((o) => Math.abs(o.multiplier - multiplier) < 0.0005) ?? null;
}

export function getMinSteppedQty(unit: ProductUnit | string): number {
  const normalizedUnit = normalizeProductUnit(unit);
  return BASE_STEP_LADDER_BY_UNIT[normalizedUnit][0];
}

export function isValidSteppedQty(unit: ProductUnit | string, qty: number): boolean {
  if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_STEPPED_QTY + 0.0005) return false;
  const normalizedUnit = normalizeProductUnit(unit);
  const rounded = Number(qty.toFixed(3));
  if (normalizedUnit === 'bunch' || normalizedUnit === 'piece') {
    return Math.abs(rounded - Math.round(rounded)) < 0.0005 && rounded >= 1 && rounded <= MAX_STEPPED_QTY;
  }
  const ladder = BASE_STEP_LADDER_BY_UNIT[normalizedUnit];
  if (ladder.some((step) => Math.abs(step - rounded) < 0.0005)) {
    return true;
  }
  if (rounded >= 4 && rounded <= MAX_STEPPED_QTY && Math.abs(rounded - Math.round(rounded)) < 0.0005) {
    return true;
  }
  return false;
}

export function isValidPackMultiplier(unit: ProductUnit | string, multiplier: number): boolean {
  return isValidSteppedQty(unit, multiplier);
}

export function getNextSteppedQty(
  unit: ProductUnit | string,
  currentQty: number,
  maxStock?: number | null
): number | null {
  const normalizedUnit = normalizeProductUnit(unit);
  const safeCurrent = Number.isFinite(currentQty) && currentQty > 0 ? Number(currentQty.toFixed(3)) : 0;
  const stockCap =
    maxStock !== undefined && maxStock !== null && Number.isFinite(Number(maxStock))
      ? Math.max(0, Number(maxStock))
      : MAX_STEPPED_QTY;
  const upperLimit = Math.min(MAX_STEPPED_QTY, stockCap);
  if (upperLimit <= 0) return null;

  let candidate: number;
  if (normalizedUnit === 'bunch' || normalizedUnit === 'piece') {
    candidate = safeCurrent < 1 ? 1 : Math.floor(safeCurrent + 0.0001) + 1;
  } else {
    const ladder = BASE_STEP_LADDER_BY_UNIT[normalizedUnit];
    const nextInLadder = ladder.find((step) => step > safeCurrent + 0.0005);
    if (nextInLadder !== undefined) {
      candidate = nextInLadder;
    } else {
      candidate = Math.max(4, Math.floor(safeCurrent + 0.0001) + 1);
    }
  }

  candidate = Number(candidate.toFixed(3));
  if (candidate > upperLimit + 0.0005) return null;
  return candidate;
}

export function getPrevSteppedQty(unit: ProductUnit | string, currentQty: number): number {
  const normalizedUnit = normalizeProductUnit(unit);
  if (!Number.isFinite(currentQty) || currentQty <= 0) return 0;
  const safeCurrent = Number(currentQty.toFixed(3));

  if (normalizedUnit === 'bunch' || normalizedUnit === 'piece') {
    const prevInt = Math.ceil(safeCurrent - 0.0001) - 1;
    return prevInt >= 1 ? prevInt : 0;
  }

  if (safeCurrent > 3 + 0.0005) {
    const prevInt = Math.ceil(safeCurrent - 0.0001) - 1;
    return prevInt >= 3 ? prevInt : 3;
  }

  const ladder = BASE_STEP_LADDER_BY_UNIT[normalizedUnit];
  for (let i = ladder.length - 1; i >= 0; i -= 1) {
    if (ladder[i] < safeCurrent - 0.0005) {
      return ladder[i];
    }
  }
  return 0;
}

export function snapToValidSteppedQty(
  unit: ProductUnit | string,
  qty: number,
  maxStock?: number | null
): number {
  const normalizedUnit = normalizeProductUnit(unit);
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  const stockCap =
    maxStock !== undefined && maxStock !== null && Number.isFinite(Number(maxStock))
      ? Math.max(0, Number(maxStock))
      : MAX_STEPPED_QTY;
  const upperLimit = Math.min(MAX_STEPPED_QTY, stockCap);
  if (upperLimit < getMinSteppedQty(normalizedUnit) - 0.0005) return 0;

  const target = Math.min(Number(qty.toFixed(3)), upperLimit);
  if (isValidSteppedQty(normalizedUnit, target)) return target;

  // Pick the highest valid stepped quantity <= target (or min step if target is smaller and fits stock)
  if (normalizedUnit === 'bunch' || normalizedUnit === 'piece') {
    const floored = Math.floor(target + 0.0005);
    return Math.max(1, Math.min(Math.floor(upperLimit + 0.0005), floored));
  }

  if (target > 3) {
    const roundedInt = Math.min(Math.floor(upperLimit + 0.0005), Math.round(target));
    return Math.max(3, roundedInt);
  }

  const ladder = BASE_STEP_LADDER_BY_UNIT[normalizedUnit];
  let best = ladder[0];
  let bestDiff = Infinity;
  for (const step of ladder) {
    if (step > upperLimit + 0.0005) break;
    const diff = Math.abs(step - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = step;
    }
  }
  return best;
}

export function calculatePackUnitPrice(baseUnitPrice: number, packMultiplier: number): number {
  if (!Number.isFinite(baseUnitPrice) || !Number.isFinite(packMultiplier) || baseUnitPrice < 0 || packMultiplier <= 0) {
    return 0;
  }
  return Math.round(baseUnitPrice * packMultiplier);
}

export function calculatePackLineTotal(
  baseUnitPrice: number,
  packMultiplier: number,
  packCount: number
): number {
  if (
    !Number.isFinite(baseUnitPrice) ||
    !Number.isFinite(packMultiplier) ||
    !Number.isFinite(packCount) ||
    baseUnitPrice < 0 ||
    packMultiplier <= 0 ||
    packCount <= 0
  ) {
    return 0;
  }
  const safeCount = Math.round(packCount);
  if (safeCount <= 0) return 0;
  return calculatePackUnitPrice(baseUnitPrice, packMultiplier) * safeCount;
}

export function getUnitRateSuffix(unit: ProductUnit | string): string {
  switch (normalizeProductUnit(unit)) {
    case 'dozen':
      return 'dozen';
    case 'bunch':
      return 'bunch';
    case 'litre':
      return 'L';
    case 'piece':
      return 'pc';
    case 'kg':
    default:
      return 'kg';
  }
}

export function getAdminUnitOptionLabel(unit: ProductUnit): string {
  switch (unit) {
    case 'kg':
      return 'Weight (kg)';
    case 'dozen':
      return 'Dozen (dozen)';
    case 'bunch':
      return 'Bunch (bunch)';
    case 'litre':
      return 'Litre (litre)';
    case 'piece':
      return 'Piece (piece)';
  }
}

export function makeCartLineKey(productId: string, packMultiplier: number): string {
  const normalizedMult = Number(Number(packMultiplier || 1).toFixed(3));
  return `${productId}::${normalizedMult}`;
}

export function formatPackShortLabel(multiplier: number, unit: ProductUnit | string): string {
  const normalizedUnit = normalizeProductUnit(unit);
  const found = findPackOption(normalizedUnit, multiplier);
  if (found) return found.shortLabel;
  if (normalizedUnit === 'kg') {
    if (multiplier < 1) return `${Math.round(multiplier * 1000)} g`;
    return `${Number(multiplier.toFixed(2))} kg`;
  }
  if (normalizedUnit === 'litre') {
    if (multiplier < 1) return `${Math.round(multiplier * 1000)} ml`;
    return `${Number(multiplier.toFixed(2))} Litre`;
  }
  if (normalizedUnit === 'dozen') {
    const clean = Number(multiplier.toFixed(2));
    return clean === 0.5 ? 'Half dozen' : clean === 2.5 ? '1 Tray' : `${clean} dozen`;
  }
  if (normalizedUnit === 'bunch') {
    const clean = Number(multiplier.toFixed(2));
    return clean === 1 ? '1 Bunch' : `${clean} Bunches`;
  }
  const clean = Number(multiplier.toFixed(2));
  return clean === 1 ? '1 Piece' : `${clean} Pieces`;
}

/**
 * Compact total label for inside the curved ProductCard stepper bar & 1-line cart strip
 * (e.g., "500 g", "1 kg", "2 kg", "1 dozen", "2 Bunches", "3 Pcs", "500 ml", "1 L").
 */
export function formatStepperQtyLabel(qty: number, unit: ProductUnit | string): string {
  const normalizedUnit = normalizeProductUnit(unit);
  const clean = Number(Number(qty || 0).toFixed(2));
  if (normalizedUnit === 'kg') {
    if (clean < 1) return `${Math.round(clean * 1000)} g`;
    return `${clean} kg`;
  }
  if (normalizedUnit === 'litre') {
    if (clean < 1) return `${Math.round(clean * 1000)} ml`;
    return `${clean} L`;
  }
  if (normalizedUnit === 'dozen') {
    if (Math.abs(clean - 0.5) < 0.001) return 'Half doz';
    if (Math.abs(clean - 2.5) < 0.001) return '1 Tray';
    return `${clean} dozen`;
  }
  if (normalizedUnit === 'bunch') {
    return clean === 1 ? '1 Bunch' : `${clean} Bunches`;
  }
  return clean === 1 ? '1 Pc' : `${clean} Pcs`;
}

export function formatPackLineDisplay(
  packMultiplier: number,
  packCount: number,
  unit: ProductUnit | string,
  packLabel?: string
): string {
  const label = packLabel?.trim() || formatPackShortLabel(packMultiplier, unit);
  const count = Math.max(1, Math.round(packCount));
  return count > 1 ? `${count} × ${label}` : label;
}
