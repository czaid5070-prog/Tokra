import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PRODUCT_UNITS,
  PACK_OPTIONS_BY_UNIT,
  calculatePackLineTotal,
  calculatePackUnitPrice,
  formatPackLineDisplay,
  formatPackShortLabel,
  getDefaultPackOption,
  getPackOptionsForUnit,
  getUnitRateSuffix,
  isValidPackMultiplier,
  makeCartLineKey,
  normalizeProductUnit,
} from './packSizes';
import { calculateCartTotals } from './calculations';
import type { CartItem, Product } from '../types';

test('ALL_PRODUCT_UNITS includes all 5 storefront units with exact pack counts', () => {
  assert.deepEqual(ALL_PRODUCT_UNITS, ['kg', 'dozen', 'bunch', 'litre', 'piece']);
  assert.equal(PACK_OPTIONS_BY_UNIT.kg.length, 11);
  assert.equal(PACK_OPTIONS_BY_UNIT.dozen.length, 7);
  assert.equal(PACK_OPTIONS_BY_UNIT.bunch.length, 5);
  assert.equal(PACK_OPTIONS_BY_UNIT.litre.length, 9);
  assert.equal(PACK_OPTIONS_BY_UNIT.piece.length, 5);
});

test('Unit multipliers and default packs match specification across all 5 units', () => {
  assert.equal(getDefaultPackOption('kg').multiplier, 1);
  assert.equal(getDefaultPackOption('dozen').multiplier, 1);
  assert.equal(getDefaultPackOption('bunch').multiplier, 1);
  assert.equal(getDefaultPackOption('litre').multiplier, 1);
  assert.equal(getDefaultPackOption('piece').multiplier, 1);

  assert.equal(getUnitRateSuffix('kg'), 'kg');
  assert.equal(getUnitRateSuffix('dozen'), 'dozen');
  assert.equal(getUnitRateSuffix('bunch'), 'bunch');
  assert.equal(getUnitRateSuffix('litre'), 'L');
  assert.equal(getUnitRateSuffix('piece'), 'pc');

  assert.equal(normalizeProductUnit('litre'), 'litre');
  assert.equal(normalizeProductUnit('piece'), 'piece');
  assert.equal(normalizeProductUnit('unknown'), 'kg');

  // Verify specific pack options exist with exact multipliers
  const kgOpts = getPackOptionsForUnit('kg');
  assert.equal(kgOpts[0].popupLabel, '250 g (1 pau)');
  assert.equal(kgOpts[0].multiplier, 0.25);

  const dozenOpts = getPackOptionsForUnit('dozen');
  const trayOpt = dozenOpts.find((o) => o.multiplier === 2.5);
  assert.ok(trayOpt);
  assert.equal(trayOpt.popupLabel, '1 Tray (30 pcs)');

  const litreOpts = getPackOptionsForUnit('litre');
  assert.equal(litreOpts[0].popupLabel, '500 ml (½ L)');
  assert.equal(litreOpts[0].multiplier, 0.5);
});

test('isValidPackMultiplier strictly allows unit allowlist and rejects forged or cross-unit multipliers', () => {
  assert.equal(isValidPackMultiplier('kg', 0.25), true);
  assert.equal(isValidPackMultiplier('kg', 0.5), true);
  assert.equal(isValidPackMultiplier('kg', 10), true);
  assert.equal(isValidPackMultiplier('kg', 0.1), false);
  assert.equal(isValidPackMultiplier('kg', -1), false);
  assert.equal(isValidPackMultiplier('kg', 0), false);
  assert.equal(isValidPackMultiplier('kg', 99), false);

  assert.equal(isValidPackMultiplier('dozen', 0.5), true);
  assert.equal(isValidPackMultiplier('dozen', 2.5), true);
  assert.equal(isValidPackMultiplier('dozen', 0.25), false);

  assert.equal(isValidPackMultiplier('bunch', 1), true);
  assert.equal(isValidPackMultiplier('bunch', 5), true);
  assert.equal(isValidPackMultiplier('bunch', 0.5), false);

  assert.equal(isValidPackMultiplier('litre', 0.5), true);
  assert.equal(isValidPackMultiplier('litre', 2.5), true);
  assert.equal(isValidPackMultiplier('litre', 0.25), false);

  assert.equal(isValidPackMultiplier('piece', 1), true);
  assert.equal(isValidPackMultiplier('piece', 5), true);
  assert.equal(isValidPackMultiplier('piece', 0.5), false);
});

test('Pack price calculations and multi-pack cart totals remain exact and consistent', () => {
  // 250 g of Rs 200/kg = Rs 50 per pack; 2 packs = Rs 100
  assert.equal(calculatePackUnitPrice(200, 0.25), 50);
  assert.equal(calculatePackLineTotal(200, 0.25, 2), 100);

  // 1 Tray (2.5 dozen) of Rs 320/dozen = Rs 800
  assert.equal(calculatePackUnitPrice(320, 2.5), 800);
  assert.equal(calculatePackLineTotal(320, 2.5, 1), 800);

  // 500 ml of Rs 220/litre = Rs 110; 3 packs = Rs 330
  assert.equal(calculatePackUnitPrice(220, 0.5), 110);
  assert.equal(calculatePackLineTotal(220, 0.5, 3), 330);

  // Multi-pack cart: same product with 1 kg (×2) AND 500 g (×1) kept as separate lines
  const tomato: Product = {
    id: 'veg_tomato',
    nameEn: 'Fresh Tomatoes',
    nameUr: 'ٹماٹر',
    category: 'everyday',
    unit: 'kg',
    pricePerUnit: 140,
    imageUrl: '',
    inStock: true,
    showOnHome: true,
    sortOrder: 1,
  };
  const cartItems: CartItem[] = [
    {
      lineKey: makeCartLineKey(tomato.id, 1),
      product: tomato,
      qty: 2,
      packMultiplier: 1,
      packCount: 2,
      packLabel: formatPackShortLabel(1, 'kg'),
    },
    {
      lineKey: makeCartLineKey(tomato.id, 0.5),
      product: tomato,
      qty: 0.5,
      packMultiplier: 0.5,
      packCount: 1,
      packLabel: formatPackShortLabel(0.5, 'kg'),
    },
  ];
  const summary = calculateCartTotals(cartItems, 50, 1000);
  assert.equal(summary.items.length, 2);
  assert.equal(summary.items[0].lineTotal, 280);
  assert.equal(summary.items[0].packLabel, '1 kg');
  assert.equal(summary.items[1].lineTotal, 70);
  assert.equal(summary.items[1].packLabel, '500 g');
  assert.equal(summary.subtotal, 350);
  assert.equal(summary.total, 400);
  assert.equal(
    formatPackLineDisplay(
      summary.items[0].packMultiplier!,
      summary.items[0].packCount!,
      summary.items[0].unit,
      summary.items[0].packLabel
    ),
    '2 × 1 kg'
  );
  assert.equal(
    formatPackLineDisplay(
      summary.items[1].packMultiplier!,
      summary.items[1].packCount!,
      summary.items[1].unit,
      summary.items[1].packLabel
    ),
    '500 g'
  );
});
