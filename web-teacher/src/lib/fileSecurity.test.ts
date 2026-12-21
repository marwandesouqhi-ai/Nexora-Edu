import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeFileName, validateImageMagicBytes, validateSafePdf } from './fileSecurity.ts';

test('sanitizeFileName removes traversal, separators, and bidi chars', () => {
  assert.equal(sanitizeFileName('../../etc/passwd'), 'etc_passwd');
  assert.equal(sanitizeFileName('..\\evil\u202Egpj.exe'), 'evilgpj.exe');
  assert.equal(sanitizeFileName('///'), 'file');
});

test('validateImageMagicBytes accepts genuine JPEG, PNG, and WebP headers', async () => {
  const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])], { type: 'image/jpeg' });
  const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])], { type: 'image/png' });
  const webp = new Blob(
    [new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])],
    { type: 'image/webp' }
  );

  await validateImageMagicBytes(jpeg, 'photo.jpg');
  await validateImageMagicBytes(png, 'shot.png');
  await validateImageMagicBytes(webp, 'banner.webp');
});

test('validateImageMagicBytes rejects SVG, HTML disguised as JPG, and PE exe disguised as PNG', async () => {
  const svg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], {
    type: 'image/svg+xml',
  });
  const htmlAsJpg = new Blob(['<!DOCTYPE html><html><script>alert(1)</script></html>'], {
    type: 'image/jpeg',
  });
  const exeAsPng = new Blob([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00])], {
    type: 'image/png',
  });

  await assert.rejects(() => validateImageMagicBytes(svg, 'x.svg'));
  await assert.rejects(() => validateImageMagicBytes(htmlAsJpg, 'fake.jpg'));
  await assert.rejects(() => validateImageMagicBytes(exeAsPng, 'fake.png'));
});

test('validateSafePdf accepts clean minimal PDF', async () => {
  const cleanPdf = new Blob(['%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n%%EOF'], {
    type: 'application/pdf',
  });
  await validateSafePdf(cleanPdf, 1024 * 1024, 'sheet.pdf');
});

test('validateSafePdf rejects active scripts, OpenAction, Launch, and spoofed bytes', async () => {
  const jsPdf = new Blob(['%PDF-1.7\n1 0 obj << /S /JavaScript /JS (app.alert(1)) >> endobj'], {
    type: 'application/pdf',
  });
  const openActionPdf = new Blob(['%PDF-1.7\n1 0 obj << /Type /Catalog /OpenAction 3 0 R >> endobj'], {
    type: 'application/pdf',
  });
  const launchPdf = new Blob(['%PDF-1.7\n1 0 obj << /Type /Action /S /Launch >> endobj'], {
    type: 'application/pdf',
  });
  const fakePdf = new Blob(['<html><script>alert(1)</script></html>'], {
    type: 'application/pdf',
  });

  await assert.rejects(() => validateSafePdf(jsPdf, 1024 * 1024, 'bad1.pdf'));
  await assert.rejects(() => validateSafePdf(openActionPdf, 1024 * 1024, 'bad2.pdf'));
  await assert.rejects(() => validateSafePdf(launchPdf, 1024 * 1024, 'bad3.pdf'));
  await assert.rejects(() => validateSafePdf(fakePdf, 1024 * 1024, 'bad4.pdf'));
});
