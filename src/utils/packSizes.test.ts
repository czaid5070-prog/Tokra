import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PRODUCT_UNITS,
  PACKING_MERGE_NOTE,
  PACK_OPTIONS_BY_UNIT,
  calculatePackLineTotal,
  calculatePackUnitPrice,
  formatPackLineDisplay,
  formatPackShortLabel,
  formatStepperQtyLabel,
  getDefaultPackOption,
  getMinSteppedQty,
  getNextSteppedQty,
  getPackOptionsForUnit,
  getPrevSteppedQty,
  getUnitRateSuffix,
  isValidPackMultiplier,
  isValidSteppedQty,
  makeCartLineKey,
  normalizeProductUnit,
  snapToValidSteppedQty,
} from './packSizes';
import { calculateCartTotals } from './calculations';
import { buildMergedCartItem, mergeCartItemsByProduct } from '../contexts/CartContext';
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

test('isValidPackMultiplier and isValidSteppedQty allow all stepped values up to 50 and reject forged/cross-unit values', () => {
  assert.equal(isValidPackMultiplier('kg', 0.25), true);
  assert.equal(isValidPackMultiplier('kg', 0.5), true);
  assert.equal(isValidPackMultiplier('kg', 0.75), true);
  assert.equal(isValidPackMultiplier('kg', 6), true);
  assert.equal(isValidPackMultiplier('kg', 10), true);
  assert.equal(isValidPackMultiplier('kg', 50), true);
  assert.equal(isValidPackMultiplier('kg', 0.1), false);
  assert.equal(isValidPackMultiplier('kg', 0.33), false);
  assert.equal(isValidPackMultiplier('kg', 3.5), false);
  assert.equal(isValidPackMultiplier('kg', -1), false);
  assert.equal(isValidPackMultiplier('kg', 0), false);
  assert.equal(isValidPackMultiplier('kg', 99), false);

  assert.equal(isValidPackMultiplier('dozen', 0.5), true);
  assert.equal(isValidPackMultiplier('dozen', 2.5), true);
  assert.equal(isValidPackMultiplier('dozen', 4), true);
  assert.equal(isValidPackMultiplier('dozen', 0.25), false);
  assert.equal(isValidSteppedQty('dozen', 3.5), false);

  assert.equal(isValidPackMultiplier('bunch', 1), true);
  assert.equal(isValidPackMultiplier('bunch', 5), true);
  assert.equal(isValidPackMultiplier('bunch', 8), true);
  assert.equal(isValidPackMultiplier('bunch', 0.5), false);

  assert.equal(isValidPackMultiplier('litre', 0.5), true);
  assert.equal(isValidPackMultiplier('litre', 2.5), true);
  assert.equal(isValidPackMultiplier('litre', 6), true);
  assert.equal(isValidPackMultiplier('litre', 0.25), false);

  assert.equal(isValidPackMultiplier('piece', 1), true);
  assert.equal(isValidPackMultiplier('piece', 5), true);
  assert.equal(isValidPackMultiplier('piece', 12), true);
  assert.equal(isValidPackMultiplier('piece', 0.5), false);
});

test('Option A stepping ladders step cleanly up and down across all 5 units', () => {
  // kg: 0.25 -> 0.5 -> 0.75 -> 1 -> 1.5 -> 2 -> 2.5 -> 3 -> 4 -> 5
  const kgSeq: number[] = [];
  let q: number | null = getMinSteppedQty('kg');
  for (let i = 0; i < 10; i++) {
    assert.ok(q !== null);
    kgSeq.push(q);
    q = getNextSteppedQty('kg', q);
  }
  assert.deepEqual(kgSeq, [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5]);
  assert.equal(getPrevSteppedQty('kg', 5), 4);
  assert.equal(getPrevSteppedQty('kg', 4), 3);
  assert.equal(getPrevSteppedQty('kg', 3), 2.5);
  assert.equal(getPrevSteppedQty('kg', 1), 0.75);
  assert.equal(getPrevSteppedQty('kg', 0.25), 0);

  // Stock ceiling respected (returns null when no higher step fits in stock)
  assert.equal(getNextSteppedQty('kg', 2, 2), null);
  assert.equal(getNextSteppedQty('kg', 1.5, 2), 2);

  // litre & dozen: 0.5 -> 1 -> 1.5 -> 2 -> 2.5 -> 3 -> 4
  for (const unit of ['litre', 'dozen'] as const) {
    const seq: number[] = [];
    let cur: number | null = getMinSteppedQty(unit);
    for (let i = 0; i < 7; i++) {
      assert.ok(cur !== null);
      seq.push(cur);
      cur = getNextSteppedQty(unit, cur);
    }
    assert.deepEqual(seq, [0.5, 1, 1.5, 2, 2.5, 3, 4]);
    assert.equal(getPrevSteppedQty(unit, 0.5), 0);
  }

  // bunch & piece: 1 -> 2 -> 3 -> 4 -> 5 -> 6
  for (const unit of ['bunch', 'piece'] as const) {
    const seq: number[] = [];
    let cur: number | null = getMinSteppedQty(unit);
    for (let i = 0; i < 6; i++) {
      assert.ok(cur !== null);
      seq.push(cur);
      cur = getNextSteppedQty(unit, cur);
    }
    assert.deepEqual(seq, [1, 2, 3, 4, 5, 6]);
    assert.equal(getPrevSteppedQty(unit, 1), 0);
  }

  // Stepper labels
  assert.equal(formatStepperQtyLabel(0.25, 'kg'), '250 g');
  assert.equal(formatStepperQtyLabel(0.5, 'kg'), '500 g');
  assert.equal(formatStepperQtyLabel(2, 'kg'), '2 kg');
  assert.equal(formatStepperQtyLabel(0.5, 'litre'), '500 ml');
  assert.equal(formatStepperQtyLabel(1, 'litre'), '1 L');
  assert.equal(formatStepperQtyLabel(0.5, 'dozen'), 'Half doz');
  assert.equal(formatStepperQtyLabel(1, 'dozen'), '1 dozen');
  assert.equal(formatStepperQtyLabel(2, 'bunch'), '2 Bunches');
  assert.equal(formatStepperQtyLabel(3, 'piece'), '3 Pcs');
  assert.ok(PACKING_MERGE_NOTE.includes('weighed together'));
});

test('Option A auto-merge collapses duplicate product lines into one clean merged cart entry', () => {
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

  // Legacy cart with two separate pack lines (1 kg × 2 AND 500 g × 1) merges to a single 2.5 kg line
  const legacyItems: CartItem[] = [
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

  const merged = mergeCartItemsByProduct(legacyItems);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].lineKey, tomato.id);
  assert.equal(merged[0].qty, 2.5);
  assert.equal(merged[0].packMultiplier, 2.5);
  assert.equal(merged[0].packCount, 1);
  assert.equal(merged[0].packLabel, '2.5 kg');

  const summary = calculateCartTotals(merged, 50, 1000);
  assert.equal(summary.items.length, 1);
  assert.equal(summary.items[0].lineTotal, 350);
  assert.equal(summary.subtotal, 350);
  assert.equal(summary.total, 400);
  assert.equal(
    formatPackLineDisplay(
      summary.items[0].packMultiplier!,
      summary.items[0].packCount!,
      summary.items[0].unit,
      summary.items[0].packLabel
    ),
    '2.5 kg'
  );

  // buildMergedCartItem snaps cleanly and caps at stockQty
  const built = buildMergedCartItem({ ...tomato, stockQty: 2 }, 3);
  assert.ok(built !== null);
  assert.equal(built.qty, 2);
  assert.equal(built.packMultiplier, 2);
  assert.equal(built.packCount, 1);
  assert.equal(snapToValidSteppedQty('kg', 0.3), 0.25);
});

test('Pack price calculations remain exact across units', () => {
  assert.equal(calculatePackUnitPrice(200, 0.25), 50);
  assert.equal(calculatePackLineTotal(200, 0.25, 2), 100);
  assert.equal(calculatePackUnitPrice(320, 2.5), 800);
  assert.equal(calculatePackLineTotal(320, 2.5, 1), 800);
  assert.equal(calculatePackUnitPrice(220, 0.5), 110);
  assert.equal(calculatePackLineTotal(220, 0.5, 3), 330);
});

