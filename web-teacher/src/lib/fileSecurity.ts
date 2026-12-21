/**
 * Client-side upload security guards against spoofed MIME types, SVG/HTML XSS,
 * executable polyglots, path traversal filenames, and active-script PDFs.
 *
 * Note: Server-side storage.rules re-enforce size, extension, and Content-Type.
 */

const DANGEROUS_EXT_RE = /\.(svgz?|html?|xhtml|xml|js|mjs|cjs|ts|php|exe|bat|cmd|sh|ps1|vbs|dll|scr)$/i;

const DANGEROUS_PDF_PATTERNS: RegExp[] = [
  /\/JavaScript\b/i,
  /\/JS\b(?=\s*(\(|<|\d+\s+\d+\s+R))/i,
  /\/OpenAction\b/i,
  /\/AA\b(?=\s*(<<|\d+\s+\d+\s+R))/i,
  /\/Launch\b/i,
  /\/RichMedia\b/i,
  /\/EmbeddedFile\b/i,
  /\/XFA\b/i,
  /\/SubmitForm\b/i,
  /\/ImportData\b/i,
  /\/GoToR\b/i,
  /javascript\s*:/i,
];

const NOT_REAL_IMAGE_ERR =
  'الملف غير آمن أو ليس صورة حقيقية (يُسمح بصور JPG / PNG / WebP فقط).';

/** Strips path separators, traversal sequences, control/bidi chars, and unsafe filename characters. */
export function sanitizeFileName(name: string, maxLen = 80): string {
  const cleaned = String(name ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/[\\/]+/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^[._]+/, '')
    .replace(/_+/g, '_')
    .slice(0, maxLen)
    .replace(/[._]+$/, '');
  return cleaned || 'file';
}

function startsWithBytes(bytes: Uint8Array, sig: number[], offset = 0): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

/**
 * Verifies the file header matches a real raster image format (JPEG, PNG, WebP, GIF, BMP, HEIC/HEIF/AVIF)
 * and rejects SVG, HTML, scripts, PHP, and native executables even if renamed to `.jpg`/`.png`.
 */
export async function validateImageMagicBytes(file: Blob, fileName?: string): Promise<void> {
  if (!file || file.size <= 0) {
    throw new Error('ملف الصورة فارغ.');
  }
  if (file.type === 'image/svg+xml' || (fileName && DANGEROUS_EXT_RE.test(fileName))) {
    throw new Error(NOT_REAL_IMAGE_ERR);
  }

  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  if (head.length < 4) {
    throw new Error(NOT_REAL_IMAGE_ERR);
  }

  // Block common text/script/binary headers explicitly
  const ascii = new TextDecoder('latin1').decode(head).trimStart().toLowerCase();
  if (
    ascii.startsWith('<svg') ||
    ascii.startsWith('<?xml') ||
    ascii.startsWith('<!doc') ||
    ascii.startsWith('<html') ||
    ascii.startsWith('<script') ||
    ascii.startsWith('<?php') ||
    (head[0] === 0x4d && head[1] === 0x5a) || // PE/EXE "MZ"
    startsWithBytes(head, [0x7f, 0x45, 0x4c, 0x46]) // ELF
  ) {
    throw new Error(NOT_REAL_IMAGE_ERR);
  }

  const isJpeg = startsWithBytes(head, [0xff, 0xd8, 0xff]);
  const isPng = startsWithBytes(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const isWebp =
    startsWithBytes(head, [0x52, 0x49, 0x46, 0x46]) && // RIFF
    startsWithBytes(head, [0x57, 0x45, 0x42, 0x50], 8); // WEBP
  const isGif = startsWithBytes(head, [0x47, 0x49, 0x46, 0x38]); // GIF8
  const isBmp = head[0] === 0x42 && head[1] === 0x4d; // BM
  const isIsoBmff = startsWithBytes(head, [0x66, 0x74, 0x79, 0x70], 4); // HEIC/HEIF/AVIF "ftyp"

  if (!isJpeg && !isPng && !isWebp && !isGif && !isBmp && !isIsoBmff) {
    throw new Error(NOT_REAL_IMAGE_ERR);
  }
}

/**
 * Validates that a PDF is genuine (`%PDF-` signature within the first 1024 bytes),
 * within size limits, and free of dangerous active content (JavaScript, OpenAction,
 * Launch, RichMedia, EmbeddedFile, XFA, form submissions, external GoToR).
 */
export async function validateSafePdf(
  file: Blob,
  maxBytes: number,
  fileName?: string
): Promise<void> {
  if (!file || file.size <= 0) {
    throw new Error('ملف PDF فارغ.');
  }
  const maxMb = Math.max(1, Math.round(maxBytes / (1024 * 1024)));
  if (file.size > maxBytes) {
    throw new Error(`حجم ملف PDF يجب ألا يتجاوز ${maxMb} ميجابايت.`);
  }
  if (file.type !== 'application/pdf') {
    throw new Error('اختر ملف PDF سليم.');
  }
  if (fileName && !/\.pdf$/i.test(fileName)) {
    throw new Error('امتداد الملف يجب أن يكون .pdf.');
  }

  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const headText = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(1024, bytes.length)));
  if (!headText.includes('%PDF-')) {
    throw new Error('الملف ليس ملف PDF حقيقي أو تم تعديل امتداده.');
  }

  const fullText = new TextDecoder('latin1').decode(bytes);
  for (const pattern of DANGEROUS_PDF_PATTERNS) {
    if (pattern.test(fullText)) {
      throw new Error(
        'تم رفض ملف PDF لاحتوائه على أكواد أو عناصر نشطة غير آمنة (مثل JavaScript أو إجراءات تلقائية).'
      );
    }
  }
}
