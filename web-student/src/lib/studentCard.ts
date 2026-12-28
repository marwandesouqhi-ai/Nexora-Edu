/**
 * The student attendance card: one permanent number, one QR, one design for every teacher. The teacher site puts the
 * centre's own name and logo at the top; the number and the QR never depend on them.
 *
 * This file and components/StudentCardView.tsx are the same in web-teacher and web-student: change both together.
 * The number is explained in functions/cards.js, which is the only place that stores it.
 */
import QRCode from 'qrcode';

export interface StudentCardData {
  /** The record id with one teacher. Only used while the server has not stored a number yet. */
  id: string;
  teacherId: string;
  fullName: string;
  gradeLevel?: string | null;
  cardId?: string | null;
  studentUid?: string | null;
}

/** The centre's name and logo, shown in place of the platform's logo on the front. */
export interface CardBrand {
  centerName?: string | null;
  logoDataUrl?: string | null;
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** MUST match cardIdFor() in functions/cards.js. */
export async function cardIdFor(studentId: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`nexora-card:${studentId}`)));
  const s = Array.from(bytes.subarray(0, 10), (b) => ALPHABET[b & 31]).join('');
  return `NX-${s.slice(0, 5)}-${s.slice(5)}`;
}

/** A card number as scanned or typed by hand; null when it is something else. */
export function parseCardId(raw: string): string | null {
  const s = raw.trim().toUpperCase().replace(/[\s\-_]/g, '');
  if (!s.startsWith('NX')) return null;
  const tail = s.slice(2).replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(tail) ? `NX-${tail.slice(0, 5)}-${tail.slice(5)}` : null;
}

export const cardNumber = async (s: StudentCardData) => s.cardId || (await cardIdFor(s.id));

/**
 * What the QR holds: the card number and nothing else. A linked student saved before cards had numbers keeps the earlier
 * account code until the server stores the number, so the card already works with all their teachers.
 */
export async function cardQrPayload(s: StudentCardData): Promise<string> {
  if (!s.cardId && s.studentUid) return `FASLY_QR|v2|uid=${s.studentUid}`;
  return cardNumber(s);
}

// ---------- drawing ----------

/** CR80 at 300 dpi is 1011 x 638. Everything is laid out in those units and drawn at twice that (600 dpi). */
export const CARD_W = 1011;
export const CARD_H = 638;
export const CARD_SCALE = 2;
export const CARD_MM = { w: 85.6, h: 54 };
const C = { navy: '#0F172A', royal: '#1D4ED8', blue: '#2563EB', emerald: '#10B981', white: '#FFFFFF' };
const FONT = "'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif";
export const CARD_SITE = 'nexoraedu.app';
export const CARD_EMAIL = 'support@nexoraedu.app';

const loaded = new Map<string, Promise<HTMLImageElement>>();
/** The official logo files, used as they are. `box` only selects which part of the file is shown. */
function logo(file: string, box: string, w: number, h: number): Promise<HTMLImageElement> {
  const key = `${file}|${box}`;
  let job = loaded.get(key);
  if (!job) {
    job = fetch(`/${file}`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error('logo'))))
      .then((svg) => {
        const sized = svg.replace(/viewBox="[^"]*"/, `viewBox="${box}" width="${w}" height="${h}"`);
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
        return img.decode().then(() => img);
      });
    loaded.set(key, job);
    job.catch(() => loaded.delete(key));
  }
  return job;
}

function newCanvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W * CARD_SCALE;
  canvas.height = CARD_H * CARD_SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.scale(CARD_SCALE, CARD_SCALE);
  ctx.textBaseline = 'middle';
  return [canvas, ctx];
}

async function fontsReady() {
  const sample = 'بطاقة حضور Nexora 0123';
  await Promise.all(['500', '600', '700'].map((w) => document.fonts?.load(`${w} 40px 'IBM Plex Sans Arabic'`, sample))).catch(() => undefined);
}

function box(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, stroke?: string, line = 0) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (!stroke) return;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = line;
  ctx.stroke();
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, o: { size: number; color: string; weight?: number; align?: CanvasTextAlign; dir?: CanvasDirection; max?: number }) {
  ctx.direction = o.dir ?? 'rtl';
  ctx.textAlign = o.align ?? 'right';
  ctx.fillStyle = o.color;
  let size = o.size;
  const font = () => (ctx.font = `${o.weight ?? 700} ${size}px ${FONT}`);
  font();
  while (o.max && size > 14 && ctx.measureText(value).width > o.max) {
    size -= 1;
    font();
  }
  ctx.fillText(value, x, y);
}

/** One line while it is still large, otherwise two balanced lines; it never leaves its area. */
function nameLines(
  ctx: CanvasRenderingContext2D,
  name: string,
  max: number,
  sizes = { one: 62, least: 44, two: 50 }
): { lines: string[]; size: number } {
  const clean = name.replace(/\s+/g, ' ').trim() || 'طالب';
  const fit = (lines: string[], from: number) => {
    let size = from;
    for (; size > 16; size -= 1) {
      ctx.font = `700 ${size}px ${FONT}`;
      if (lines.every((l) => ctx.measureText(l).width <= max)) break;
    }
    return size;
  };
  const one = fit([clean], sizes.one);
  if (one >= sizes.least) return { lines: [clean], size: one };
  const words = clean.split(' ');
  let best = { lines: [clean], size: one };
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const size = fit(lines, sizes.two);
    if (size > best.size) best = { lines, size };
  }
  return best;
}

function drawQr(ctx: CanvasRenderingContext2D, payload: string, frame: { x: number; y: number; size: number }) {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'Q' });
  const n = qr.modules.size;
  const quiet = 4;
  // whole pixels only: a blurred module edge is what makes a printed code hard to read
  const cell = Math.floor((frame.size * CARD_SCALE) / (n + quiet * 2)) / CARD_SCALE;
  const side = cell * n;
  const x0 = Math.round((frame.x + (frame.size - side) / 2) * CARD_SCALE) / CARD_SCALE;
  const y0 = Math.round((frame.y + (frame.size - side) / 2) * CARD_SCALE) / CARD_SCALE;
  ctx.fillStyle = C.navy;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.modules.get(r, c)) ctx.fillRect(x0 + c * cell, y0 + r * cell, cell, cell);
  }
}

/** The centre's logo, or null when it has none or the picture cannot be opened. */
async function centerLogo(dataUrl?: string | null): Promise<HTMLImageElement | null> {
  if (!dataUrl || !/^data:image\/(webp|jpeg|png);base64,/.test(dataUrl)) return null;
  const img = new Image();
  img.src = dataUrl;
  return img.decode().then(
    () => (img.naturalWidth && img.naturalHeight ? img : null),
    () => null
  );
}

/** The logo at the right edge with the name beside it, inside the area the platform's logo takes. */
function drawCenter(ctx: CanvasRenderingContext2D, name: string, picture: HTMLImageElement | null, right: number, width: number) {
  const top = 36;
  const height = 104;
  let taken = 0;
  if (picture) {
    const scale = Math.min((name ? 150 : 385) / picture.naturalWidth, height / picture.naturalHeight);
    const w = picture.naturalWidth * scale;
    const h = picture.naturalHeight * scale;
    ctx.drawImage(picture, right - w, top + (height - h) / 2, w, h);
    taken = w + 18;
  }
  if (!name) return;
  const { lines, size } = nameLines(ctx, name, width - taken, { one: 44, least: 30, two: 34 });
  lines.forEach((l, i) =>
    text(ctx, l, right - taken, top + height / 2 + (i - (lines.length - 1) / 2) * size * 1.3, { size, color: C.navy, max: width - taken })
  );
}

export async function drawCardFront(s: StudentCardData, brand?: CardBrand | null): Promise<HTMLCanvasElement> {
  const [number, payload, mark, own] = await Promise.all([
    cardNumber(s),
    cardQrPayload(s),
    logo('nexora-logo.svg', '0 0 1000 260', 1000, 260),
    centerLogo(brand?.logoDataUrl),
    fontsReady(),
  ]);
  const centerName = brand?.centerName?.trim() ?? '';
  const [canvas, ctx] = newCanvas();

  const bg = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  bg.addColorStop(0, C.white);
  bg.addColorStop(1, '#EFF5FF');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.lineWidth = 1.5;
  for (const [x, y, rs] of [
    [0, 0, [90, 120, 150, 180]],
    [CARD_W, 0, [70, 100, 130]],
    [CARD_W, 470, [90, 120, 150]],
  ] as [number, number, number[]][]) {
    for (const r of rs) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(37,99,235,0.13)';
      ctx.stroke();
    }
  }

  // bottom band: a light curve, a blue curve, then the band itself
  const wave = (dy: number, fill: string | CanvasGradient) => {
    ctx.beginPath();
    ctx.moveTo(0, 510 + dy);
    ctx.bezierCurveTo(250, 590 + dy, 640, 560 + dy, CARD_W, 488 + dy);
    ctx.lineTo(CARD_W, CARD_H);
    ctx.lineTo(0, CARD_H);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  wave(-22, '#DBEAFE');
  wave(-9, C.emerald);
  const band = ctx.createLinearGradient(0, 0, CARD_W, 0);
  band.addColorStop(0, C.blue);
  band.addColorStop(0.45, C.royal);
  band.addColorStop(1, C.navy);
  wave(0, band);
  text(ctx, 'اعرض الرمز للمدرس أو المساعد في الحصة', CARD_W / 2, 597, { size: 33, color: C.white, weight: 600, align: 'center', max: 900 });

  const frame = { x: 56, y: 82, size: 366 };
  box(ctx, frame.x, frame.y, frame.size, frame.size, 26, C.white, C.emerald, 6);
  drawQr(ctx, payload, { x: frame.x + 6, y: frame.y + 6, size: frame.size - 12 });

  const right = 957;
  const width = right - 468;
  if (centerName || own) drawCenter(ctx, centerName, own, right, width);
  else ctx.drawImage(mark, right - 372, 40, 385, 100);
  const pill = 'بطاقة حضور الطالب';
  ctx.font = `600 27px ${FONT}`;
  const pillW = ctx.measureText(pill).width + 52;
  box(ctx, right - pillW, 150, pillW, 50, 25, C.emerald);
  text(ctx, pill, right - pillW / 2, 176, { size: 27, color: C.white, weight: 600, align: 'center' });

  const { lines, size } = nameLines(ctx, s.fullName, width);
  const step = size * 1.3;
  const mid = s.gradeLevel ? 275 : 300;
  lines.forEach((l, i) => text(ctx, l, right, mid + (i - (lines.length - 1) / 2) * step, { size, color: C.navy }));
  if (s.gradeLevel) text(ctx, s.gradeLevel, right, 366, { size: 32, color: '#059669', weight: 600, max: width });

  const id = `ID: ${number}`;
  ctx.font = `700 29px ${FONT}`;
  const idW = ctx.measureText(id).width + 48;
  box(ctx, right - idW, 402, idW, 52, 16, '#DBEAFE');
  text(ctx, id, right - idW / 2, 429, { size: 29, color: C.navy, align: 'center', dir: 'ltr' });
  return canvas;
}

export async function drawCardBack(): Promise<HTMLCanvasElement> {
  const [symbol, wordmark] = await Promise.all([
    logo('nexora-symbol.svg', '120 170 800 700', 800, 700),
    logo('nexora-logo-dark.svg', '305 80 665 92', 665, 92),
    fontsReady(),
  ]);
  const [canvas, ctx] = newCanvas();
  const bg = ctx.createLinearGradient(0, CARD_H, CARD_W, 0);
  bg.addColorStop(0, C.navy);
  bg.addColorStop(0.55, '#132450');
  bg.addColorStop(1, '#1E3A8A');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.strokeStyle = 'rgba(147,197,253,0.13)';
  ctx.lineWidth = 1.5;
  for (const m of [1, -1]) {
    for (let i = 0; i < 5; i++) {
      const x = m === 1 ? 0 : CARD_W;
      ctx.beginPath();
      ctx.moveTo(x, 60 + i * 34);
      ctx.lineTo(x + m * (110 - i * 14), 60 + i * 34);
      ctx.lineTo(x + m * (190 - i * 14), 140 + i * 34);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + m * (190 - i * 14), 140 + i * 34, 3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const strip = ctx.createLinearGradient(0, 0, CARD_W, 0);
  strip.addColorStop(0, '#059669');
  strip.addColorStop(0.5, C.emerald);
  strip.addColorStop(1, '#059669');
  ctx.fillStyle = strip;
  ctx.fillRect(0, 0, CARD_W, 12);

  box(ctx, CARD_W / 2 - 66, 44, 132, 122, 26, C.white);
  ctx.drawImage(symbol, CARD_W / 2 - 48, 63, 96, 84);
  ctx.drawImage(wordmark, CARD_W / 2 - 145, 186, 290, 40);

  box(ctx, 78, 254, CARD_W - 156, 264, 26, 'rgba(255,255,255,0.09)', 'rgba(255,255,255,0.2)', 1.5);
  [
    ['بطاقة شخصية مخصصة لتسجيل الحضور فقط'],
    ['يُرجى الحفاظ على رمز QR واضحًا وغير تالف'],
    ['في حالة الفقد يُرجى التواصل مع المدرس أو المساعد'],
  ].forEach(([line], i) => {
    const y = 312 + i * 74;
    ctx.fillStyle = C.emerald;
    ctx.beginPath();
    ctx.arc(888, y, 8, 0, Math.PI * 2);
    ctx.fill();
    text(ctx, line, 862, y, { size: 32, color: C.white, weight: 500, max: 740 });
  });

  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 556, CARD_W, CARD_H - 556);
  ctx.fillStyle = C.emerald;
  ctx.fillRect(0, 552, CARD_W, 4);
  text(ctx, CARD_SITE, 62, 598, { size: 28, color: C.white, weight: 600, align: 'left', dir: 'ltr' });
  text(ctx, CARD_EMAIL, CARD_W - 62, 598, { size: 28, color: C.white, weight: 600, align: 'right', dir: 'ltr' });
  return canvas;
}

// ---------- files and paper ----------

function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** A PNG that knows its physical size, so Word, a printer driver or a print shop opens it at 85.6 x 54 mm. */
export async function cardPng(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'));
  const png = new Uint8Array(await blob.arrayBuffer());
  const chunk = new Uint8Array(21);
  const v = new DataView(chunk.buffer);
  v.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
  v.setUint32(8, Math.round((canvas.width * 1000) / CARD_MM.w));
  v.setUint32(12, Math.round((canvas.height * 1000) / CARD_MM.h));
  chunk[16] = 1;
  v.setUint32(17, crc32(chunk.subarray(4, 17)));
  const at = 33; // right after the PNG signature and IHDR
  return new Blob([png.subarray(0, at), chunk, png.subarray(at)], { type: 'image/png' });
}

export async function cardFileName(s: StudentCardData, side: 'Front' | 'Back'): Promise<string> {
  const name = s.fullName.trim().replace(/[\\/:*?"<>|.]+/g, '').replace(/\s+/g, '_').slice(0, 50);
  return `Nexora_Edu_Card_${side}_${name}_${await cardNumber(s)}.png`;
}

export async function downloadCardSide(s: StudentCardData, side: 'Front' | 'Back', brand?: CardBrand | null): Promise<void> {
  const blob = await cardPng(side === 'Front' ? await drawCardFront(s, brand) : await drawCardBack());
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = await cardFileName(s, side);
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/**
 * The pages to print, sized in millimetres so nothing is scaled.
 *   A4    front and back side by side, five students a page, with cut lines
 *   CR80  one card face per page, for a card printer
 */
export async function cardPrintHtml(students: StudentCardData[], paper: 'A4' | 'CR80', brand?: CardBrand | null): Promise<string> {
  const back = (await drawCardBack()).toDataURL('image/png');
  const fronts: string[] = [];
  for (const s of students) fronts.push((await drawCardFront(s, brand)).toDataURL('image/png'));
  const size = `width:${CARD_MM.w}mm;height:${CARD_MM.h}mm;`;
  const face = (src: string) => `<img class="face" src="${src}" alt="">`;
  const pages: string[] = [];
  if (paper === 'CR80') fronts.forEach((f) => pages.push(`<section>${face(f)}</section>`, `<section>${face(back)}</section>`));
  else {
    for (let i = 0; i < fronts.length; i += 5) {
      pages.push(`<section>${fronts.slice(i, i + 5).map((f) => `<div class="pair">${face(f)}${face(back)}</div>`).join('')}</section>`);
    }
  }
  return `<!doctype html><html lang="ar"><head><meta charset="utf-8"><title>Nexora Edu Student Card</title><style>
  @page { size: ${paper === 'A4' ? 'A4 portrait' : `${CARD_MM.w}mm ${CARD_MM.h}mm`}; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; }
  section { break-after: page; ${paper === 'A4' ? 'padding: 10mm 19.4mm 0;' : `${size}overflow:hidden;`} }
  section:last-child { break-after: auto; }
  .face { display: block; ${size} }
  .pair { display: flex; width: ${CARD_MM.w * 2}mm; margin-bottom: 1.5mm; outline: 0.1mm dashed #94a3b8; }
</style></head><body>${pages.join('')}</body></html>`;
}

export async function printCards(students: StudentCardData[], paper: 'A4' | 'CR80' = 'A4', brand?: CardBrand | null): Promise<void> {
  const html = await cardPrintHtml(students, paper, brand);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  if (!win) {
    frame.remove();
    throw new Error('print');
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  await Promise.all(Array.from(win.document.images, (i) => i.decode().catch(() => undefined)));
  win.addEventListener('afterprint', () => window.setTimeout(() => frame.remove(), 1000));
  win.focus();
  win.print();
  window.setTimeout(() => frame.remove(), 60_000);
}
