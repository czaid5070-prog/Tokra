import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatArchiveDayLabel,
  getPktOrderPrefix,
  isUntouchedDefaultPrefix,
  matchesOrderSearch,
  resolveOrderPrefixDateKey,
} from './orderSearch';

test('getPktOrderPrefix uses Pakistan Standard Time (UTC+5) across midnight boundaries', () => {
  // 2026-12-30 19:05 UTC = 2026-12-31 00:05 PKT
  assert.equal(getPktOrderPrefix(new Date('2026-12-30T19:05:00Z')), 'TK-1231-');
  // 2026-12-31 18:59 UTC = 2026-12-31 23:59 PKT
  assert.equal(getPktOrderPrefix(new Date('2026-12-31T18:59:00Z')), 'TK-1231-');
  // 2026-12-31 19:00 UTC = 2027-01-01 00:00 PKT
  assert.equal(getPktOrderPrefix(new Date('2026-12-31T19:00:00Z')), 'TK-0101-');
});

test('isUntouchedDefaultPrefix treats empty and bare default prefix as non-filtering', () => {
  assert.equal(isUntouchedDefaultPrefix('', 'TK-1231-'), true);
  assert.equal(isUntouchedDefaultPrefix('   ', 'TK-1231-'), true);
  assert.equal(isUntouchedDefaultPrefix('TK-1231-', 'TK-1231-'), true);
  assert.equal(isUntouchedDefaultPrefix('#tk-1231-', 'TK-1231-'), true);
  assert.equal(isUntouchedDefaultPrefix('TK-1231-1', 'TK-1231-'), false);
  assert.equal(isUntouchedDefaultPrefix('TK-1230-', 'TK-1231-'), false);
  assert.equal(isUntouchedDefaultPrefix('Ali', 'TK-1231-'), false);
});

test('matchesOrderSearch keeps older orders visible when untouched and supports shorthand, name, and phone matching', () => {
  const defaultPrefix = 'TK-0101-';
  const todayOrder = {
    orderNumber: 'TK-0101-0001',
    customerName: 'Bilal Ahmed',
    customerPhone: '03001234567',
  };
  const yesterdayOrder = {
    orderNumber: 'TK-1231-0009',
    customerName: 'Ayesha Khan',
    customerPhone: '+92 321-9876543',
  };

  // Untouched bare default prefix does NOT hide yesterday's order
  assert.equal(matchesOrderSearch(todayOrder, 'TK-0101-', defaultPrefix), true);
  assert.equal(matchesOrderSearch(yesterdayOrder, 'TK-0101-', defaultPrefix), true);

  // Shorthand numeric suffix matches zero-padded sequence cleanly
  assert.equal(matchesOrderSearch(todayOrder, 'TK-0101-1', defaultPrefix), true);
  assert.equal(matchesOrderSearch(yesterdayOrder, 'TK-0101-1', defaultPrefix), false);
  assert.equal(matchesOrderSearch(yesterdayOrder, 'TK-1231-9', defaultPrefix), true);

  // Ignores #, hyphens, spaces, and case
  assert.equal(matchesOrderSearch(todayOrder, '#tk 0101 0001', defaultPrefix), true);

  // Customer name & phone (including 03xx vs 923xx normalization)
  assert.equal(matchesOrderSearch(todayOrder, 'bilal', defaultPrefix), true);
  assert.equal(matchesOrderSearch(yesterdayOrder, '03219876543', defaultPrefix), true);
  assert.equal(matchesOrderSearch(todayOrder, '923001234', defaultPrefix), true);
  assert.equal(matchesOrderSearch(todayOrder, 'Ayesha', defaultPrefix), false);
});

test('resolveOrderPrefixDateKey resolves MMDD prefixes cleanly including year rollover and rejects invalid dates', () => {
  assert.equal(resolveOrderPrefixDateKey('TK-1215-', '2026-12-31'), '2026-12-15');
  assert.equal(resolveOrderPrefixDateKey('#TK-1215-0004', '2027-01-02'), '2026-12-15');
  assert.equal(resolveOrderPrefixDateKey('TK-0101-1', '2027-01-01'), '2027-01-01');
  assert.equal(resolveOrderPrefixDateKey('TK-0230-0001', '2026-12-31'), null);
  assert.equal(resolveOrderPrefixDateKey('Bilal', '2026-12-31'), null);
  assert.equal(formatArchiveDayLabel('2026-12-15'), 'Dec 15');
});
