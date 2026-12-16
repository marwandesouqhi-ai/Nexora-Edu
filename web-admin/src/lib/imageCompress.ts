/**
 * Client-side image compression used before any image is stored in Firestore.
 * - Rejects non-images and absurdly large inputs early.
 * - Honours EXIF orientation, flattens transparency onto white (JPEG/WebP have no alpha here).
 * - Prefers WebP (~30% smaller than JPEG), falls back to JPEG where the browser cannot encode WebP.
 * - Steps quality then dimensions down until the data URL fits `maxChars`.
 */
export interface CompressOptions {
  /** Hard ceiling for the resulting data-URL length (matches the Firestore rule limit, with headroom). */
  maxChars: number;
  /** Longest side to start from (px). */
  maxSide?: number;
  /** Reject inputs above this size before decoding (bytes). Default 20 MB. */
  maxInputBytes?: number;
}

export interface CompressResult {
  dataUrl: string;
  /** Approximate stored size in bytes. */
  bytes: number;
  originalBytes: number;
  mime: 'image/webp' | 'image/jpeg';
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

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

export async function compressImage(file: File, opts: CompressOptions): Promise<CompressResult> {
  const { maxChars, maxSide = 1280, maxInputBytes = 20 * 1024 * 1024 } = opts;
  if (!file.type.startsWith('image/')) throw new Error('الملف المختار ليس صورة.');
  if (file.size > maxInputBytes) throw new Error('الصورة كبيرة جداً (أكثر من 20 ميجابايت).');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('تعذر قراءة الصورة، جرّب صيغة JPG أو PNG.');
  }

  const mime: CompressResult['mime'] = canEncodeWebp() ? 'image/webp' : 'image/jpeg';
  const qualities = [0.8, 0.68, 0.55];
  let side = maxSide;
  try {
    for (let step = 0; step < 7; step++) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('المتصفح لا يدعم معالجة الصور.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const q of qualities) {
        const dataUrl = canvas.toDataURL(mime, q);
        if (dataUrl.length <= maxChars) {
          return { dataUrl, bytes: Math.round(dataUrl.length * 0.75), originalBytes: file.size, mime };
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
  return r.originalBytes > r.bytes
    ? `تم ضغط الصورة من ${formatBytes(r.originalBytes)} إلى ${formatBytes(r.bytes)}`
    : `حجم الصورة ${formatBytes(r.bytes)}`;
}
