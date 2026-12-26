// One light static server for the three built apps (single-page fallback, like Firebase Hosting).
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPS } from './env.mjs';

const cache = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.cache');
/** The live site's script rule, so that code the browser would refuse there fails here too. The rest would close the emulators. */
const HOSTING = JSON.parse(readFileSync(path.resolve(cache, '..', '..', '..', 'firebase.json'), 'utf8')).hosting;
const SITE = { student: 'nexora-edu-app', teacher: 'nexora-edu-teachers', admin: 'nexora-edu-admin' };
const scriptRule = (name) => {
  const csp = HOSTING.find((h) => h.site === SITE[name]).headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
  return csp.split(';').map((d) => d.trim()).filter((d) => /^(script|worker)-src /.test(d)).join('; ');
};
const TYPES = { '.wasm': 'application/wasm', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
for (const [name, url] of Object.entries(APPS)) {
  const root = path.join(cache, name);
  if (!existsSync(path.join(root, 'index.html'))) throw new Error(`Build the apps first: npm run build:apps (missing ${name})`);
  const csp = scriptRule(name);
  http.createServer((req, res) => {
    const file = path.join(root, path.normalize(decodeURIComponent(new URL(req.url, url).pathname)));
    const real = file.startsWith(root) && existsSync(file) && statSync(file).isFile() ? file : path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(real)] ?? 'application/octet-stream', 'content-security-policy': csp });
    createReadStream(real).pipe(res);
  }).listen(Number(new URL(url).port), 'localhost');
}
