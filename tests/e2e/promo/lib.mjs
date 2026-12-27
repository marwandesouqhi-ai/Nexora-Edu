// Promo recorder: visible cursor + click ring in-page; click-zoom is added in post with ffmpeg
// (crop/scale driven by the click timeline). Emulator demo only.
import { chromium } from 'playwright';
import ffmpegPath from 'ffmpeg-static';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

export const W = 1280, H = 720;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const INIT = `
(() => {
  if (window.__promo) return;
  window.__promo = true;
  const mk = () => {
    if (!document.body || document.getElementById('__cur')) return;
    const c = document.createElement('div');
    c.id = '__cur';
    c.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:30px;height:30px;left:640px;top:360px;transform:translate(-5px,-3px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))';
    c.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24"><path d="M3 2l7 19 2.8-7.7L21 10.5z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const r = document.createElement('div');
    r.id = '__ring';
    r.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;width:54px;height:54px;border-radius:50%;border:3px solid #FB923C;background:rgba(251,146,60,.28);left:-100px;top:-100px;transform:translate(-50%,-50%) scale(.3);opacity:0';
    document.body.append(r, c);
  };
  const tick = () => { mk(); requestAnimationFrame(tick); };
  tick();
  let lx = 640, ly = 360;
  addEventListener('mousemove', (e) => { lx = e.clientX; ly = e.clientY; const c = document.getElementById('__cur'); if (c) { c.style.left = lx + 'px'; c.style.top = ly + 'px'; } }, true);
  addEventListener('mousedown', (e) => {
    const r = document.getElementById('__ring'); if (!r) return;
    r.style.transition = 'none'; r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px'; r.style.opacity = '1'; r.style.transform = 'translate(-50%,-50%) scale(.3)';
    requestAnimationFrame(() => requestAnimationFrame(() => { r.style.transition = 'transform .5s ease-out, opacity .5s ease-out'; r.style.transform = 'translate(-50%,-50%) scale(1.6)'; r.style.opacity = '0'; }));
  }, true);
})();
`;

export async function launch(name, dir, opts = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ channel: 'msedge', headless: true, args: opts.fakeCam ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${opts.fakeCam}`] : [] });
  const context = await browser.newContext({ permissions: opts.fakeCam ? ['camera'] : [], viewport: { width: W, height: H }, locale: 'ar-EG', recordVideo: { dir, size: { width: W, height: H } } });
  await context.addInitScript(INIT);
  const page = await context.newPage();
  const rec = new Recorder(browser, context, page, name);
  return rec;
}

class Recorder {
  constructor(browser, context, page, name) {
    Object.assign(this, { browser, context, page, name, x: 640, y: 360, segs: [], caps: [], t0: Date.now() });
    this.video = page.video();
  }
  /** goto + wait for a ready element, retrying (the dev server can stall right after a restart). */
  async open(url, ready) {
    for (let i = 0; i < 5; i++) {
      try { await this.page.goto(url, { waitUntil: 'commit', timeout: 25000 }); await ready.waitFor({ timeout: 25000 }); return; }
      catch { console.log('retry open', i + 1); }
    }
    throw new Error('cannot open ' + url);
  }
  now() { return (Date.now() - this.t0) / 1000; }

  async moveTo(x, y, ms = 480) {
    const steps = Math.max(8, Math.round(ms / 16));
    const sx = this.x, sy = this.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      await this.page.mouse.move(sx + (x - sx) * e, sy + (y - sy) * e);
      await sleep(ms / steps);
    }
    this.x = x; this.y = y;
  }

  async center(loc) {
    await loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < 90 || r.bottom > innerHeight - 40) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    await sleep(650);
    const b = await loc.boundingBox();
    if (!b) throw new Error('no box');
    return { x: b.x + b.width / 2, y: b.y + Math.min(b.height / 2, 30), box: b };
  }

  caption(text) {
    const t = this.now();
    if (this.capCur) this.caps.push({ ...this.capCur, b: t });
    this.capCur = text ? { a: t + 0.1, text } : null;
  }

  beginZoom(x, y, s) { this.cur = { a: this.now(), x, y, s }; return sleep(420); }
  async endZoom() { if (!this.cur) return; this.cur.b = this.now(); this.segs.push(this.cur); this.cur = null; await sleep(300); }

  async click(loc, { zoom = 1.7, hold = 180 } = {}) {
    const { x, y } = await this.center(loc.first());
    await this.moveTo(x, y);
    if (zoom > 1) await this.beginZoom(x, y, zoom);
    await sleep(hold);
    await this.page.mouse.down(); await sleep(70); await this.page.mouse.up();
    await sleep(520);
    if (zoom > 1) await this.endZoom();
  }

  async type(loc, text, { zoom = 1.6, delay = 48 } = {}) {
    const { x, y } = await this.center(loc.first());
    await this.moveTo(x, y);
    if (zoom > 1) await this.beginZoom(x, y, zoom);
    await sleep(200);
    await this.page.mouse.down(); await sleep(60); await this.page.mouse.up();
    await sleep(250);
    await loc.first().pressSequentially(text, { delay });
    await sleep(450);
    if (zoom > 1) await this.endZoom();
  }

  async select(loc, label) {
    const { x, y } = await this.center(loc.first());
    await this.moveTo(x, y);
    await this.beginZoom(x, y, 1.6);
    await sleep(300);
    await loc.first().selectOption({ label });
    await sleep(700);
    await this.endZoom();
  }

  /** Gentle scroll like a person reading. */
  async scroll(px, ms = 1400) {
    const steps = Math.round(ms / 16);
    for (let i = 0; i < steps; i++) { await this.page.mouse.wheel(0, px / steps); await sleep(16); }
    await sleep(400);
  }

  async finish(outFile) {
    await sleep(1500);
    await this.context.close();
    const webm = outFile.replace(/\.mp4$/, '.raw.webm');
    await this.video.saveAs(webm);
    this.caption(null);
    const pngs = await renderCaptions(this.browser, this.caps, outFile);
    await renderBadge(this.browser, badgePng(outFile));
    await this.browser.close();
    encode(webm, outFile, this.segs, this.caps, pngs);
  }
}

/** Smooth zoom timeline -> ffmpeg scale(eval=frame)+crop. */
export function encode(inFile, outFile, segs, caps = [], pngs = []) {
  const R = 0.42; // ramp seconds
  const f = (n) => Number(n).toFixed(3);
  // trapezoid window with smoothstep: 0 outside, 1 between a+R and b
  const win = (s) => {
    const p = `(clip((t-${f(s.a)})/${R},0,1)-clip((t-${f(s.b)})/${R},0,1))`;
    return `(${p}*${p}*(3-2*${p}))`;
  };
  const wins = segs.map(win);
  const Z = segs.length ? `(1${segs.map((s, i) => `+${f(s.s - 1)}*${wins[i]}`).join('')})` : '1';
  // weighted centre (shift towards each target while its window is on)
  const sumW = segs.length ? `(0.0001${wins.map((w) => `+${w}`).join('')})` : '1';
  const cx = segs.length ? `(${W / 2}+(${segs.map((s, i) => `${f(s.x - W / 2)}*${wins[i]}`).join('+')})/${sumW}*min(1,${sumW}))` : `${W / 2}`;
  const cy = segs.length ? `(${H / 2}+(${segs.map((s, i) => `${f(s.y - H / 2)}*${wins[i]}`).join('+')})/${sumW}*min(1,${sumW}))` : `${H / 2}`;
  const filter =
    `[0:v]fps=30,scale=w='trunc(${W}*${Z}/2)*2':h='trunc(${H}*${Z}/2)*2':eval=frame:flags=bicubic,` +
    `crop=${W}:${H}:x='clip(${cx}*${Z}-${W / 2},0,${W}*${Z}-${W})':y='clip(${cy}*${Z}-${H / 2},0,${H}*${Z}-${H})',format=yuv420p[v0]`;
  const total = (caps.length ? caps[caps.length - 1].b : 0) + 5;
  let chain = '', last = 'v0';
  caps.forEach((c, i) => {
    const n = i + 1;
    chain += `;[${n}:v]format=rgba,fade=t=in:st=${f(c.a)}:d=0.35:alpha=1,fade=t=out:st=${f(c.b - 0.35)}:d=0.35:alpha=1[c${n}];[${last}][c${n}]overlay=0:0:enable='between(t,${f(c.a)},${f(c.b)})'[o${n}]`;
    last = `o${n}`;
  });
  // always-on brand badge (Nexora Tech) under the captions
  const bi = pngs.length + 1;
  chain += `;[${bi}:v]format=rgba[badge];[${last}][badge]overlay=0:0[ob]`;
  last = 'ob';
  const full = filter + chain;
  const script = outFile + '.filter.txt';
  fs.writeFileSync(script, full);
  const capInputs = [...pngs, badgePng(outFile)].flatMap((p) => ['-loop', '1', '-framerate', '30', '-t', String(total), '-i', p]);
  const r = spawnSync(ffmpegPath, ['-y', '-i', inFile, ...capInputs, '-filter_complex_script', script, '-map', `[${last}]`, '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-movflags', '+faststart', outFile], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stderr.slice(-2500)); throw new Error('ffmpeg failed'); }
  fs.rmSync(script, { force: true });
}

export const badgePng = (outFile) => outFile.replace(/\.mp4$/, '.badge.png');
const FONT = "Cairo, 'Segoe UI', Tahoma, sans-serif";
/** Caption bars as transparent PNGs (browser text shaping handles Arabic properly). */
export async function renderCaptions(browser, caps, outFile) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'ar-EG' });
  const page = await ctx.newPage();
  const files = [];
  for (let i = 0; i < caps.length; i++) {
    await page.setContent(`<html dir="rtl"><body style="margin:0;background:transparent;width:${W}px;height:${H}px;position:relative;font-family:${FONT}">
      <div style="position:absolute;left:0;right:0;bottom:0;height:150px;background:linear-gradient(to top,rgba(4,30,22,.88),rgba(4,30,22,0))"></div>
      <div style="position:absolute;left:50%;bottom:34px;transform:translateX(-50%);max-width:1080px;display:flex;align-items:center;gap:14px;background:rgba(6,40,30,.92);border:1.5px solid rgba(16,185,129,.7);border-radius:18px;padding:14px 30px;box-shadow:0 8px 30px rgba(0,0,0,.35)">
        <span style="width:10px;height:10px;border-radius:50%;background:#10B981;box-shadow:0 0 12px #10B981;flex:none"></span>
        <span style="color:#fff;font-size:29px;font-weight:700;line-height:1.5;text-align:center">${caps[i].text}</span>
      </div></body></html>`);
    await page.waitForTimeout(250);
    const p = outFile.replace(/\.mp4$/, `.cap${i}.png`);
    await page.screenshot({ path: p, omitBackground: true });
    files.push(p);
  }
  await ctx.close();
  return files;
}

export async function renderBadge(browser, file) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'ar-EG' });
  const page = await ctx.newPage();
  await page.setContent(`<html dir="rtl"><body style="margin:0;background:transparent;width:${W}px;height:${H}px;position:relative;font-family:${FONT}">
    <div style="position:absolute;left:50%;bottom:7px;transform:translateX(-50%);color:#d1fae5;font-size:14px;font-weight:600;letter-spacing:.3px;text-shadow:0 1px 4px rgba(0,0,0,.8);opacity:.95">منصة Nexora Edu — تحت تطوير شركة <b style="color:#34d399">Nexora Tech</b></div></body></html>`);
  await page.waitForTimeout(250);
  await page.screenshot({ path: file, omitBackground: true });
  await ctx.close();
}

/** Full-screen branded title card as PNG (intro / outro). */
export async function renderCard(browser, { title, sub, logo }, file) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'ar-EG' });
  const page = await ctx.newPage();
  await page.setContent(`<html dir="rtl"><body style="margin:0;width:${W}px;height:${H}px;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:20px;font-family:${FONT};background:radial-gradient(circle at 50% 35%,#0d7a5a,#06281e 70%);color:#fff;text-align:center">
    <img src="${logo}" style="width:132px;height:132px;border-radius:30px;box-shadow:0 12px 40px rgba(0,0,0,.4)">
    <div style="font-size:64px;font-weight:800;letter-spacing:1px">Nexora Edu</div>
    <div style="font-size:36px;font-weight:700;max-width:980px;line-height:1.5">${title}</div>
    <div style="font-size:25px;color:#a7f3d0;max-width:980px;line-height:1.6">${sub}</div>
    <div style="margin-top:14px;font-size:24px;font-weight:700;padding:10px 28px;border:1.5px solid rgba(52,211,153,.7);border-radius:999px;background:rgba(0,0,0,.25)">تحت تطوير شركة <span style="color:#34d399">Nexora Tech</span></div></body></html>`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: file });
  await ctx.close();
}
