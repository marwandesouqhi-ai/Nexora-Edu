/**
 * Unified client-side image compressor used before uploading or embedding images.
 * - Rejects non-images and inputs larger than 20 MB early.
 * - Preserves EXIF orientation and flattens alpha onto white before encoding.
 * - Converts automatically to WebP (with JPEG fallback) at balanced quality so output stays under ~150 KB.
 */

export type ImagePresetName = 'receipt' | 'examQuestion' | 'adBanner' | 'avatar' | 'logo';

export interface CompressOptions {
  /** Hard ceiling for the resulting data-URL length. */
  maxChars: number;
  /** Hard ceiling for approximate encoded byte size. */
  maxBytes?: number;
  /** Longest side in pixels to start from. */
  maxSide?: number;
  /** Quality ladder to try at each resize step. */
  qualities?: number[];
  /** Reject inputs above this size before decoding (bytes). Default 20 MB. */
  maxInputBytes?: number;
}

export const IMAGE_PRESETS: Record<ImagePresetName, Required<Omit<CompressOptions, 'maxInputBytes'>>> = {
  receipt: { maxSide: 1280, maxChars: 200_000, maxBytes: 150 * 1024, qualities: [0.78, 0.68, 0.56] },
  examQuestion: { maxSide: 1280, maxChars: 200_000, maxBytes: 150 * 1024, qualities: [0.78, 0.68, 0.56] },
  adBanner: { maxSide: 1280, maxChars: 200_000, maxBytes: 150 * 1024, qualities: [0.80, 0.70, 0.58] },
  avatar: { maxSide: 400, maxChars: 110_000, maxBytes: 80 * 1024, qualities: [0.78, 0.66, 0.54] },
  logo: { maxSide: 400, maxChars: 110_000, maxBytes: 80 * 1024, qualities: [0.80, 0.68, 0.56] },
};

export interface CompressResult {
  dataUrl: string;
  blob: Blob;
  bytes: number;
  originalBytes: number;
  mime: 'image/webp' | 'image/jpeg';
  width: number;
  height: number;
}

let webpSupported: boolean | null = null;
function canEncodeWebp(): boolean {
  if (webpSupported === null) {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      webpSupported = c.toDataURL('image/webp').startsWith('data:image/webp');
    } catch {
      webpSupported = false;
    }
  }
  return webpSupported;
}

function dataUrlToBlob(dataUrl: string, mime: string): Blob {
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export async function compressImage(
  file: File,
  optsOrPreset: CompressOptions | ImagePresetName = 'adBanner'
): Promise<CompressResult> {
  const opts: CompressOptions = typeof optsOrPreset === 'string' ? IMAGE_PRESETS[optsOrPreset] : optsOrPreset;
  const {
    maxChars,
    maxBytes = Math.round(maxChars * 0.75),
    maxSide = 1280,
    qualities = [0.80, 0.70, 0.58],
    maxInputBytes = 20 * 1024 * 1024,
  } = opts;

  if (!/^image\/(jpeg|png|webp|gif|heic|heif|bmp|avif)$/.test(file.type)) {
    throw new Error('الملف المختار ليس صورة مدعومة (JPG أو PNG أو WebP).');
  }
  if (file.size > maxInputBytes) throw new Error('الصورة كبيرة جداً (أكثر من 20 ميجابايت).');

  if (/\.(svgz?|html?|xhtml|xml|js|mjs|cjs|php|exe|bat|cmd|sh|ps1|vbs|dll|scr)$/i.test(file.name)) {
    throw new Error('الملف غير آمن أو ليس صورة حقيقية (يُسمح بصور JPG / PNG / WebP فقط).');
  }
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const ascii = new TextDecoder('latin1').decode(head).trimStart().toLowerCase();
  const isJpeg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng =
    head.length >= 8 &&
    head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
    head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a;
  const isWebp =
    head.length >= 12 &&
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;
  const isGif = head.length >= 4 && head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38;
  const isBmp = head.length >= 2 && head[0] === 0x42 && head[1] === 0x4d;
  const isIsoBmff =
    head.length >= 8 && head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70;
  if (
    ascii.startsWith('<svg') || ascii.startsWith('<?xml') || ascii.startsWith('<!doc') ||
    ascii.startsWith('<html') || ascii.startsWith('<script') || ascii.startsWith('<?php') ||
    (!isJpeg && !isPng && !isWebp && !isGif && !isBmp && !isIsoBmff)
  ) {
    throw new Error('الملف غير آمن أو ليس صورة حقيقية (يُسمح بصور JPG / PNG / WebP فقط).');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('تعذر قراءة الصورة، جرّب صيغة JPG أو PNG أو WebP.');
  }

  const mime: CompressResult['mime'] = canEncodeWebp() ? 'image/webp' : 'image/jpeg';
  let side = maxSide;

  try {
    for (let step = 0; step < 7; step++) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('المتصفح لا يدعم معالجة الصور.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);

      for (const q of qualities) {
        const dataUrl = canvas.toDataURL(mime, q);
        const bytes = Math.round((dataUrl.length - (dataUrl.indexOf(',') + 1)) * 0.75);
        if (dataUrl.length <= maxChars && bytes <= maxBytes) {
          return {
            dataUrl,
            blob: dataUrlToBlob(dataUrl, mime),
            bytes,
            originalBytes: file.size,
            mime,
            width,
            height,
          };
        }
      }
      side = Math.round(side * 0.8);
    }
  } finally {
    bitmap.close();
  }

  throw new Error('الصورة كبيرة جداً حتى بعد الضغط، اختر صورة أصغر.');
}

export function compressionNote(r: CompressResult): string {
  const fmt = r.mime === 'image/webp' ? 'WebP' : 'JPEG';
  return r.originalBytes > r.bytes
    ? `تم ضغط الصورة (${fmt} ${r.width}×${r.height}) من ${formatBytes(r.originalBytes)} إلى ${formatBytes(r.bytes)}`
    : `حجم الصورة (${fmt} ${r.width}×${r.height}): ${formatBytes(r.bytes)}`;
}
