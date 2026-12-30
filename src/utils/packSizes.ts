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

export function isValidPackMultiplier(unit: ProductUnit | string, multiplier: number): boolean {
  return findPackOption(unit, multiplier) !== null;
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
