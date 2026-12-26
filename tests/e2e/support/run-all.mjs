// Runs every spec file (or the ones named on the command line) on its own fresh emulators.
// The functions emulator keeps one process per function, so one long run would exhaust a small machine.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT_ID } from './env.mjs';

const e2e = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wanted = process.argv.slice(2);
const files = readdirSync(path.join(e2e, 'specs')).filter((f) => f.endsWith('.spec.mjs') && (!wanted.length || wanted.some((w) => f.startsWith(w)))).sort();
const out = path.join(e2e, 'reports');
mkdirSync(out, { recursive: true });
let failed = 0;
let started = false; // leftovers are only ours once this script has started emulators on free ports
const busy = (port) => new Promise((res) => {
  const c = net.connect(port, '127.0.0.1', () => { c.destroy(); res(true); });
  c.on('error', () => res(false));
});
/** Windows sometimes leaves the test database running after its emulators close. Only processes of the test project are touched. */
function stopLeftovers() {
  if (process.platform !== 'win32' || !PROJECT_ID.startsWith('demo-')) return;
  spawnSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object { $_.CommandLine -like '*--project_id ${PROJECT_ID} *' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`]);
}
/** The previous emulators need a moment to let go of their ports. */
async function portsFree() {
  for (let i = 0; i < 30; i++) {
    if (!(await Promise.all([9099, 8086, 5001, 9199, 4400].map(busy))).some(Boolean)) return;
    if (i === 10 && started) stopLeftovers();
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log('Emulator ports are still in use: stop the leftover emulators first.');
  process.exit(1);
}
for (const f of files) {
  await portsFree();
  const report = path.join(out, f.replace('.spec.mjs', '.json'));
  writeFileSync(report, '{}');
  const start = () => spawnSync(`npx --yes firebase-tools@13.35.1 emulators:exec --only auth,functions,firestore,storage --project ${PROJECT_ID} "npm --prefix tests/e2e run test:specs -- specs/${f}${process.env.E2E_GREP ? ` -g ${process.env.E2E_GREP}` : ""}"`, {
    timeout: 15 * 60_000, cwd: path.resolve(e2e, '..', '..'), shell: true, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, E2E_REPORT: report, E2E_OUTPUT: path.join(e2e, 'test-results', f.slice(0, 2)) },
  });
  started = true;
  let run = start();
  if (!JSON.parse(readFileSync(report, 'utf8')).suites) { await portsFree(); run = start(); }
  writeFileSync(report.replace('.json', '.log'), run.stdout + run.stderr); // what the functions printed
  const results = [];
  const walk = (s) => { s.specs?.forEach((x) => results.push([x.ok, x.title + (x.tests[0]?.status === 'flaky' ? ' (passed on the second try)' : ''), x.tests[0]?.results.at(-1)])); s.suites?.forEach(walk); };
  JSON.parse(readFileSync(report, 'utf8')).suites?.forEach(walk);
  if (!results.length) { failed += 1; console.log(`FAIL ${f}: did not run\n${(run.stdout + run.stderr).slice(-2500)}`); }
  for (const [ok, title, r] of results) {
    if (!ok) failed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${title}`);
    if (!ok) console.log(`     ${r?.error?.location?.file?.split(/[\\/]/).pop()}:${r?.error?.location?.line} ${(r?.error?.message ?? r?.status ?? '').replace(/\u001b\[[0-9;]*m/g, '').slice(0, 900).replace(/\n+/g, '\n     ')}`);
  }
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
