import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IMAGE_PRESETS,
  MAX_RAW_IMAGE_BYTES,
  buildCompressedFilename,
  computeTargetDimensions,
  formatCompressionChip,
  formatFileSize,
  getPresetConfig,
  shouldSkipCompression,
} from './imageCompress';

test('IMAGE_PRESETS enforce product, banner, document, and logo bounds cleanly', () => {
  const product = getPresetConfig('product');
  assert.equal(product.maxEdge, 1100);
  assert.equal(product.hardMaxBytes, 300_000);
  assert.equal(product.preserveTransparency, false);

  const banner = getPresetConfig('banner');
  assert.equal(banner.maxEdge, 1500);
  assert.equal(banner.hardMaxBytes, 450_000);

  const doc = getPresetConfig('document');
  assert.equal(doc.maxEdge, 1700);
  assert.equal(doc.hardMaxBytes, 600_000);
  assert.ok(doc.initialQuality >= 0.82);

  const logo = getPresetConfig('logo');
  assert.equal(logo.maxEdge, 800);
  assert.equal(logo.preserveTransparency, true);

  assert.equal(MAX_RAW_IMAGE_BYTES, 20 * 1024 * 1024);
  assert.ok(IMAGE_PRESETS.product);
});

test('computeTargetDimensions scales proportionally and never upscales small photos', () => {
  assert.deepEqual(computeTargetDimensions(4000, 3000, 1100), { width: 1100, height: 825 });
  assert.deepEqual(computeTargetDimensions(3000, 4000, 1700), { width: 1275, height: 1700 });
  assert.deepEqual(computeTargetDimensions(800, 600, 1100), { width: 800, height: 600 });
});

test('shouldSkipCompression skips already-optimized photos and re-encodes large or PNG photos', () => {
  // Already optimized WebP product photo -> skip
  assert.equal(
    shouldSkipCompression({
      mimeType: 'image/webp',
      sizeBytes: 120_000,
      width: 900,
      height: 900,
      preset: 'product',
    }),
    true
  );

  // Oversized 4K camera JPEG -> do not skip
  assert.equal(
    shouldSkipCompression({
      mimeType: 'image/jpeg',
      sizeBytes: 4_800_000,
      width: 4032,
      height: 3024,
      preset: 'document',
    }),
    false
  );

  // Uncompressed PNG product photo -> convert to WebP/JPEG
  assert.equal(
    shouldSkipCompression({
      mimeType: 'image/png',
      sizeBytes: 150_000,
      width: 800,
      height: 800,
      preset: 'product',
    }),
    false
  );

  // Compact PNG logo -> preserve transparency & skip
  assert.equal(
    shouldSkipCompression({
      mimeType: 'image/png',
      sizeBytes: 90_000,
      width: 512,
      height: 512,
      preset: 'logo',
    }),
    true
  );
});

test('buildCompressedFilename updates extension cleanly to match output MIME type', () => {
  assert.equal(buildCompressedFilename('IMG_20270101.PNG', 'image/webp'), 'IMG_20270101.webp');
  assert.equal(buildCompressedFilename('mandi.bill.jpeg', 'image/jpeg'), 'mandi.bill.jpg');
  assert.equal(buildCompressedFilename('qr-code', 'image/png'), 'qr-code.png');
});

test('formatFileSize and formatCompressionChip render compact human-readable size feedback', () => {
  assert.equal(formatFileSize(4.8 * 1024 * 1024), '4.8 MB');
  assert.equal(formatFileSize(145 * 1024), '145 KB');
  assert.equal(formatCompressionChip(4.8 * 1024 * 1024, 145 * 1024, false), '4.8 MB → 145 KB');
  assert.equal(formatCompressionChip(110 * 1024, 110 * 1024, true), '110 KB · Optimized');
});
