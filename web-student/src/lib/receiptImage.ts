/**
 * Turns the picture of a transfer into the only kind the server accepts: WebP, at most 1600px and 500 KB.
 * Drawing it again on a canvas also drops what the camera wrote inside it (place, device, time).
 */
const MAX_ORIGINAL = 10 * 1024 * 1024;
const TARGET = 300 * 1024;
const HARD_CAP = 500 * 1024;
const MAX_SIDE = 1600;
const ACCEPTED = 'الصور المقبولة: JPG أو PNG أو WebP أو HEIC';

type Kind = 'jpeg' | 'png' | 'webp' | 'heic';
const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'];

/** From the first bytes: a renamed PDF or video is not a picture, whatever its name says. */
export function kindOf(head: Uint8Array): Kind | null {
  const text = (a: number, b: number) => String.fromCharCode(...head.subarray(a, b));
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (head[0] === 0x89 && text(1, 4) === 'PNG') return 'png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  if (text(4, 8) === 'ftyp' && HEIC_BRANDS.includes(text(8, 12))) return 'heic';
  return null;
}

type Source = { image: CanvasImageSource; width: number; height: number };

function shrinkTo(source: Source, side: number): HTMLCanvasElement {
  const scale = Math.min(1, side / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#fff'; // a transparent picture would turn black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source.image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** iPhone pictures on a browser that cannot open them itself. The decoder is loaded only then. */
async function openHeic(file: File): Promise<Source> {
  const { default: libheif } = await import('libheif-js/wasm-bundle');
  const first = new libheif.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()))[0];
  if (!first) throw new Error('empty heic');
  const width = first.get_width();
  const height = first.get_height();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  const pixels = ctx.createImageData(width, height);
  await new Promise<void>((resolve, reject) => first.display(pixels, (done) => (done ? resolve() : reject(new Error('heic failed')))));
  ctx.putImageData(pixels, 0, 0);
  return { image: canvas, width, height };
}

async function open(file: File, kind: Kind): Promise<Source> {
  try {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return { image, width: image.width, height: image.height };
  } catch (e) {
    if (kind === 'heic') return openHeic(file);
    throw e;
  }
}

/** Safari has no WebP writer of its own: there the encoder is loaded. */
async function toWebp(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const own = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
  if (own?.type === 'image/webp') return own;
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const { default: encode } = await import('@jsquash/webp/encode');
  return new Blob([await encode(pixels, { quality: Math.round(quality * 100) })], { type: 'image/webp' });
}

/** Throws an Arabic message the student can act on. */
export async function prepareReceipt(file: File): Promise<Blob> {
  if (file.size > MAX_ORIGINAL) throw new Error('الصورة أكبر من 10 ميجا. خد لقطة شاشة للإيصال وارفعها');
  const kind = kindOf(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  if (!kind) throw new Error(`الملف ده مش صورة مقبولة. ${ACCEPTED}. ملفات PDF مش مقبولة، خد لقطة شاشة للإيصال`);
  let source: Source;
  try {
    source = await open(file, kind);
  } catch {
    throw new Error('مش قادرين نفتح الصورة دي. خد لقطة شاشة للإيصال وارفعها');
  }
  let best: Blob | null = null;
  try {
    // smaller steps only for a picture that is still heavy
    for (const [side, quality] of [[MAX_SIDE, 0.8], [MAX_SIDE, 0.65], [1300, 0.6], [1000, 0.5]] as const) {
      const blob = await toWebp(shrinkTo(source, side), quality);
      if (!best || blob.size < best.size) best = blob;
      if (best.size <= TARGET) break;
    }
  } catch {
    throw new Error('المتصفح ده مش قادر يجهز الصورة. حدّثه أو جرّب من Chrome');
  } finally {
    if ('close' in source.image) source.image.close();
  }
  if (!best || best.size > HARD_CAP) throw new Error('الصورة كبيرة حتى بعد ضغطها. خد لقطة شاشة للإيصال وارفعها');
  return best;
}
