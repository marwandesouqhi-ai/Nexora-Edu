// Render the canonical Nexora Edu symbol into the asset formats used by each web portal.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('../tests/e2e/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'branding/nexora-symbol.svg'), 'utf8');
const inner = source.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const symbol = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="120 170 800 700">${inner}</svg>`;
const icon = (maskable = false) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${maskable ? 0 : 112}" fill="#F2F6FF"/><svg x="${maskable ? 88 : 59}" y="${maskable ? 88 : 65}" width="${maskable ? 336 : 394}" height="${maskable ? 336 : 382}" viewBox="120 170 800 700">${inner}</svg></svg>`;
const searchIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#F2F6FF"/><svg x="44" y="48" width="424" height="416" viewBox="120 170 800 700">${inner}</svg></svg>`;
const wordmark = fs.readFileSync(path.join(root, 'branding/nexora-wordmark.svg'), 'utf8');
const wordmarkBox = wordmark.match(/viewBox="([^"]+)"/)[1];
const wordmarkInner = wordmark.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 260" role="img" aria-label="Nexora Edu"><svg x="14" y="10" width="270" height="240" viewBox="120 170 800 700">${inner}</svg><svg x="305" y="80" width="665" height="92" viewBox="${wordmarkBox}">${wordmarkInner}</svg></svg>`;
const stacked = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 630" role="img" aria-label="Nexora Edu"><svg x="130" y="10" width="560" height="490" viewBox="120 170 800 700">${inner}</svg><svg x="77.5" y="510" width="665" height="92" viewBox="${wordmarkBox}">${wordmarkInner}</svg></svg>`;
const darkFull = full.replaceAll('#2447D8', '#79A1FF').replaceAll('#3882F6', '#5C91FF').replaceAll('#0A9F78', '#28C89B');
function ico(png) {
  const h = Buffer.alloc(22); h.writeUInt16LE(1, 2); h.writeUInt16LE(1, 4);
  h[6] = 32; h[7] = 32; h.writeUInt16LE(1, 10); h.writeUInt16LE(32, 12);
  h.writeUInt32LE(png.length, 14); h.writeUInt32LE(22, 18); return Buffer.concat([h, png]);
}
(async () => {
  const candidates = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean);
  const executablePath = candidates.find(p => fs.existsSync(p));
  const browser = await chromium.launch(executablePath ? { executablePath, headless: true } : { headless: true });
  try {
    const page = await browser.newPage();
    async function render(svg, width, height) {
      await page.setViewportSize({ width, height });
      await page.setContent(`<html><body style="margin:0;width:${width}px;height:${height}px;overflow:hidden">${svg}</body></html>`);
      await page.locator('body > svg').evaluate(el => { el.style.width = '100%'; el.style.height = '100%'; el.style.display = 'block'; });
      return page.screenshot({ omitBackground: true });
    }
    const sizes = { 'favicon-16.png': 16, 'favicon-32.png': 32, 'apple-touch-icon.png': 180, 'icon-192.png': 192, 'icon-512.png': 512, 'logo-icon.png': 512 };
    const images = {};
    for (const [name, size] of Object.entries(sizes)) images[name] = await render(icon(), size, size);
    images['icon-maskable-512.png'] = await render(icon(true), 512, 512);
    for (const size of [48, 96]) images[`favicon-${size}.png`] = await render(searchIcon, size, size);
    images['logo-full.png'] = await render(full, 1000, 260);
    fs.writeFileSync(path.join(root, 'branding/nexora-logo.svg'), full);
    fs.writeFileSync(path.join(root, 'branding/nexora-logo-stacked.svg'), stacked);
    fs.writeFileSync(path.join(root, 'branding/nexora-logo-dark.svg'), darkFull);
    fs.writeFileSync(path.join(root, 'branding/nexora-logo-stacked.png'), await render(stacked, 820, 630));
    const dataImage = (mime, bytes) => 'data:' + mime + ';base64,' + Buffer.from(bytes).toString('base64');
    const fullImage = dataImage('image/svg+xml', full);
    const darkImage = dataImage('image/svg+xml', darkFull);
    await page.setViewportSize({ width: 1060, height: 520 });
    await page.setContent('<html><body style="margin:0;font:18px Segoe UI,Arial;background:#e9eef8;color:#172554"><section style="padding:22px;background:white"><div>Light background</div><img style="width:650px;height:auto" src="' + fullImage + '"></section><section style="padding:22px;background:#101827;color:white"><div>Dark background</div><img style="width:650px;height:auto" src="' + darkImage + '"></section><section style="padding:22px;display:flex;align-items:center;gap:20px">Favicon sizes ' + [16,32,48,96].map(size => '<span>' + size + 'px <img style="vertical-align:middle" width="' + size + '" height="' + size + '" src="' + dataImage('image/png', images['favicon-' + size + '.png']) + '"></span>').join('') + '</section></body></html>');
    await page.screenshot({ path: path.join(root, 'branding/nexora-preview.png'), fullPage: true });
    images['favicon.ico'] = ico(images['favicon-32.png']);
    for (const app of ['web-teacher', 'web-student', 'web-admin']) {
      const dir = path.join(root, app, 'public');
      for (const [name, bytes] of Object.entries(images)) fs.writeFileSync(path.join(dir, name), bytes);
      fs.writeFileSync(path.join(dir, 'nexora-symbol.svg'), symbol);
      fs.writeFileSync(path.join(dir, 'nexora-logo.svg'), full);
      fs.writeFileSync(path.join(dir, 'nexora-logo-dark.svg'), darkFull);
      fs.writeFileSync(path.join(dir, 'favicon.svg'), icon());
      if (app === 'web-student') for (const size of [192, 512]) fs.writeFileSync(path.join(dir, `student-icon-${size}.png`), images[`icon-${size}.png`]);
    }
    console.log('Generated unified Nexora Edu assets for teacher, student and admin portals.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
