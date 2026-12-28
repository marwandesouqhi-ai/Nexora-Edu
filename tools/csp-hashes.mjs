// The pages allow only their own inline scripts: Content-Security-Policy in firebase.json lists the SHA-256 of each one.
//   node tools/csp-hashes.mjs          after a build: writes the hashes into firebase.json
//   node tools/csp-hashes.mjs --check  fails when a built page has an inline script firebase.json does not list
// A site name (student, teacher, admin) limits either to one site. Hosting runs the check before every deploy.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITES = { student: 'nexora-edu-app', teacher: 'nexora-edu-teachers', admin: 'nexora-edu-admin' };
const args = process.argv.slice(2);
const check = args.includes('--check');
const names = args.filter((a) => a in SITES);

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : path.join(dir, e.name)));

/** Browsers hash the text after turning CRLF into LF. Scripts with src, and data such as JSON-LD, need no hash. */
export function inlineScriptHashes(html) {
  const found = [];
  for (const [, attrs, body] of html.replace(/\r\n?/g, '\n').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/i.test(attrs) || /type\s*=\s*["']?application\/(ld\+)?json/i.test(attrs)) continue;
    found.push(`'sha256-${createHash('sha256').update(body).digest('base64')}'`);
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = path.join(root, 'firebase.json');
  let text = readFileSync(file, 'utf8');
  let failed = false;
  for (const name of names.length ? names : Object.keys(SITES)) {
    const pages = files(path.join(root, `web-${name}`, 'dist')).filter((f) => f.endsWith('.html'));
    const hashes = [...new Set(pages.flatMap((f) => inlineScriptHashes(readFileSync(f, 'utf8'))))].sort();
    const site = JSON.parse(text).hosting.find((h) => h.site === SITES[name]);
    const csp = site.headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value;
    const rule = csp.match(/script-src [^;]*/)[0];
    const next = [...rule.split(' ').filter((v) => v !== "'unsafe-inline'" && !v.startsWith("'sha256-")), ...hashes].join(' ');
    if (next.split(' ').sort().join() === rule.split(' ').sort().join()) {
      console.log(`${name}: ${hashes.length} inline scripts in ${pages.length} pages, all listed`);
    } else if (check) {
      console.error(`${name}: firebase.json does not match the built pages. Run: node tools/csp-hashes.mjs ${name}`);
      failed = true;
    } else {
      // the same rule can be written for two sites only if they are identical, so replace this site's whole policy
      const at = text.indexOf(JSON.stringify(csp), text.indexOf(`"site": "${SITES[name]}"`));
      const old = JSON.stringify(csp);
      text = text.slice(0, at) + JSON.stringify(csp.replace(rule, () => next)) + text.slice(at + old.length);
      console.log(`${name}: ${hashes.length} hashes written`);
    }
  }
  if (!check) writeFileSync(file, text);
  if (failed) process.exit(1);
}
