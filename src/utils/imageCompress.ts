/**
 * Universal client-side image auto-compressor for Tokra (zero external dependencies).
 *
 * Uses native `createImageBitmap(file, { imageOrientation: 'from-image' })` with an
 * `HTMLImageElement` fallback + `<canvas>` / `toBlob` so EXIF rotation is preserved,
 * WebP is preferred with JPEG/PNG fallback, transparent areas are flattened onto white
 * for JPEG output, and raw camera shots up to 20 MB are shrunk cleanly before upload.
 */

export type ImageCompressPreset = 'product' | 'banner' | 'document' | 'logo';

export interface ImagePresetConfig {
  id: ImageCompressPreset;
  maxEdge: number;
  minEdgeFallback: number;
  initialQuality: number;
  minQuality: number;
  targetBytes: number;
  hardMaxBytes: number;
  preserveTransparency: boolean;
}

export const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB pre-compression limit

export const IMAGE_PRESETS: Record<ImageCompressPreset, ImagePresetConfig> = {
  product: {
    id: 'product',
    maxEdge: 1100,
    minEdgeFallback: 640,
    initialQuality: 0.8,
    minQuality: 0.56,
    targetBytes: 190_000,
    hardMaxBytes: 300_000,
    preserveTransparency: false,
  },
  banner: {
    id: 'banner',
    maxEdge: 1500,
    minEdgeFallback: 960,
    initialQuality: 0.82,
    minQuality: 0.58,
    targetBytes: 300_000,
    hardMaxBytes: 450_000,
    preserveTransparency: false,
  },
  document: {
    id: 'document',
    maxEdge: 1700,
    minEdgeFallback: 1100,
    initialQuality: 0.84,
    minQuality: 0.62,
    targetBytes: 380_000,
    hardMaxBytes: 600_000,
    preserveTransparency: false,
  },
  logo: {
    id: 'logo',
    maxEdge: 800,
    minEdgeFallback: 480,
    initialQuality: 0.9,
    minQuality: 0.72,
    targetBytes: 160_000,
    hardMaxBytes: 300_000,
    preserveTransparency: true,
  },
};

export interface CompressedImageResult {
  file: File;
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  mimeType: string;
  skipped: boolean;
  isImage: boolean;
  summaryLabel: string;
}

export function getPresetConfig(preset: ImageCompressPreset = 'product'): ImagePresetConfig {
  return IMAGE_PRESETS[preset] ?? IMAGE_PRESETS.product;
}

export function formatFileSize(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe >= 1024 * 1024) {
    return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(safe / 1024))} KB`;
}

export function formatCompressionChip(
  originalBytes: number,
  compressedBytes: number,
  skipped = false
): string {
  if (skipped || compressedBytes >= originalBytes) {
    return `${formatFileSize(compressedBytes)} · Optimized`;
  }
  return `${formatFileSize(originalBytes)} → ${formatFileSize(compressedBytes)}`;
}

export function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  maxEdge: number
): { width: number; height: number } {
  const w = Math.max(1, Math.round(srcWidth));
  const h = Math.max(1, Math.round(srcHeight));
  const longest = Math.max(w, h);
  if (longest <= maxEdge) {
    return { width: w, height: h };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

export function buildCompressedFilename(originalName: string, outputMime: string): string {
  const ext =
    outputMime === 'image/webp'
      ? '.webp'
      : outputMime === 'image/png'
      ? '.png'
      : '.jpg';
  const cleaned = (originalName || 'photo').trim() || 'photo';
  const base = cleaned.replace(/\.[^/.]+$/, '');
  return `${base || 'photo'}${ext}`;
}

export function shouldSkipCompression(params: {
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  preset: ImageCompressPreset;
}): boolean {
  const cfg = getPresetConfig(params.preset);
  const mime = (params.mimeType || '').toLowerCase();
  const isAlreadyEfficient = cfg.preserveTransparency
    ? mime === 'image/webp' || mime === 'image/png'
    : mime === 'image/webp' || mime === 'image/jpeg' || mime === 'image/jpg';
  if (!isAlreadyEfficient) return false;
  const longest = Math.max(params.width, params.height);
  return longest <= cfg.maxEdge && params.sizeBytes <= cfg.targetBytes;
}

let cachedWebpSupport: boolean | null = null;

function supportsWebpCanvasEncode(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  if (typeof document === 'undefined') {
    cachedWebpSupport = false;
    return false;
  }
  try {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    const dataUrl = c.toDataURL('image/webp', 0.8);
    cachedWebpSupport = dataUrl.startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read processed image data.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read processed image.'));
    reader.readAsDataURL(blob);
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Canvas encoding returned empty output.'));
        },
        mimeType,
        quality
      );
      return;
    }
    try {
      const dataUrl = canvas.toDataURL(mimeType, quality);
      const parts = dataUrl.split(',');
      const bin = atob(parts[1] || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      resolve(new Blob([bytes], { type: mimeType }));
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Canvas encoding failed.'));
    }
  });
}

interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeImageSource(file: File): Promise<DecodedImageSource> {
  // Prefer createImageBitmap with EXIF orientation honored natively
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fall back to HTMLImageElement decoding below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new Error(
            'This photo format (such as HEIC) could not be read by your browser. Please upload a JPG, PNG, or WebP image.'
          )
        );
      el.src = objectUrl;
    });

    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => {
        URL.revokeObjectURL(objectUrl);
      },
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Compresses an uploaded image file according to the requested preset (`product`, `banner`, `document`, `logo`).
 * Non-image files (e.g. PDFs) are returned untouched.
 */
export async function compressImageUpload(
  file: File,
  preset: ImageCompressPreset = 'product'
): Promise<CompressedImageResult> {
  const originalBytes = file.size;
  const mimeLower = (file.type || '').toLowerCase();

  // Leave non-image files (e.g. PDFs) untouched
  if (mimeLower && !mimeLower.startsWith('image/')) {
    return {
      file,
      dataUrl: '',
      originalBytes,
      compressedBytes: originalBytes,
      width: 0,
      height: 0,
      mimeType: file.type,
      skipped: true,
      isImage: false,
      summaryLabel: formatFileSize(originalBytes),
    };
  }

  if (originalBytes > MAX_RAW_IMAGE_BYTES) {
    throw new Error('Image is larger than 20 MB. Please choose a smaller photo.');
  }

  if (mimeLower === 'image/svg+xml') {
    throw new Error('SVG files are not allowed. Please upload a JPG, PNG, or WebP photo.');
  }

  const cfg = getPresetConfig(preset);
  const decoded = await decodeImageSource(file);

  try {
    const { width: srcW, height: srcH } = decoded;
    if (srcW <= 0 || srcH <= 0) {
      throw new Error('Could not read image dimensions. Please try another photo.');
    }

    // Skip lossy re-encode if already well-optimized within dimensions and target size
    if (
      shouldSkipCompression({
        mimeType: mimeLower,
        sizeBytes: originalBytes,
        width: srcW,
        height: srcH,
        preset,
      })
    ) {
      const dataUrl = await blobToDataUrl(file);
      return {
        file,
        dataUrl,
        originalBytes,
        compressedBytes: originalBytes,
        width: srcW,
        height: srcH,
        mimeType: mimeLower || 'image/jpeg',
        skipped: true,
        isImage: true,
        summaryLabel: formatCompressionChip(originalBytes, originalBytes, true),
      };
    }

    const useWebp = supportsWebpCanvasEncode();
    const outMime = useWebp
      ? 'image/webp'
      : cfg.preserveTransparency
      ? 'image/png'
      : 'image/jpeg';

    let currentMaxEdge = cfg.maxEdge;
    let dims = computeTargetDimensions(srcW, srcH, currentMaxEdge);
    let bestBlob: Blob | null = null;
    let bestDims = dims;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processor is unavailable in this browser.');
    }

    const renderAndEncode = async (
      targetW: number,
      targetH: number,
      quality: number
    ): Promise<Blob> => {
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, targetW, targetH);
      if (outMime === 'image/jpeg') {
        // Flatten transparent PNG/WebP areas onto clean white when saving as JPEG
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(decoded.source, 0, 0, targetW, targetH);
      return canvasToBlob(canvas, outMime, outMime === 'image/png' ? undefined : quality);
    };

    // Pass 1: step quality gently down from initialQuality toward targetBytes
    let quality = cfg.initialQuality;
    for (let step = 0; step < 5; step++) {
      const blob = await renderAndEncode(dims.width, dims.height, quality);
      bestBlob = blob;
      bestDims = dims;
      if (blob.size <= cfg.targetBytes || outMime === 'image/png') {
        break;
      }
      if (blob.size <= cfg.hardMaxBytes && quality <= cfg.minQuality + 0.04) {
        break;
      }
      const nextQuality = Number((quality - 0.06).toFixed(2));
      if (nextQuality < cfg.minQuality) break;
      quality = nextQuality;
    }

    // Pass 2: if still above hardMaxBytes (e.g. very dense 4K photo), step dimensions down while keeping readability
    let resizeAttempts = 0;
    while (
      bestBlob &&
      bestBlob.size > cfg.hardMaxBytes &&
      resizeAttempts < 3 &&
      Math.max(dims.width, dims.height) > cfg.minEdgeFallback
    ) {
      resizeAttempts += 1;
      currentMaxEdge = Math.max(cfg.minEdgeFallback, Math.round(currentMaxEdge * 0.82));
      dims = computeTargetDimensions(srcW, srcH, currentMaxEdge);
      const blob = await renderAndEncode(dims.width, dims.height, cfg.minQuality);
      bestBlob = blob;
      bestDims = dims;
    }

    // Release canvas backing memory promptly on mobile
    canvas.width = 0;
    canvas.height = 0;

    if (!bestBlob) {
      throw new Error('Could not optimize photo. Please try again.');
    }

    // If re-encoding somehow made an already-valid image larger AND original was <= hardMaxBytes, keep original
    if (
      bestBlob.size >= originalBytes &&
      originalBytes <= cfg.hardMaxBytes &&
      (mimeLower === 'image/webp' || mimeLower === 'image/jpeg' || mimeLower === 'image/png') &&
      Math.max(srcW, srcH) <= cfg.maxEdge
    ) {
      const dataUrl = await blobToDataUrl(file);
      return {
        file,
        dataUrl,
        originalBytes,
        compressedBytes: originalBytes,
        width: srcW,
        height: srcH,
        mimeType: mimeLower,
        skipped: true,
        isImage: true,
        summaryLabel: formatCompressionChip(originalBytes, originalBytes, true),
      };
    }

    const outName = buildCompressedFilename(file.name, outMime);
    const compressedFile = new File([bestBlob], outName, {
      type: outMime,
      lastModified: Date.now(),
    });
    const dataUrl = await blobToDataUrl(bestBlob);

    return {
      file: compressedFile,
      dataUrl,
      originalBytes,
      compressedBytes: bestBlob.size,
      width: bestDims.width,
      height: bestDims.height,
      mimeType: outMime,
      skipped: false,
      isImage: true,
      summaryLabel: formatCompressionChip(originalBytes, bestBlob.size, false),
    };
  } finally {
    decoded.cleanup();
  }
}

/**
 * Backwards-compatible wrapper returning the compressed data URL string.
 */
export async function compressImageFile(
  file: File,
  preset: ImageCompressPreset = 'product'
): Promise<string> {
  const result = await compressImageUpload(file, preset);
  return result.dataUrl;
}
