import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT_ID } from './env.mjs';

const e2e = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : ['teacher', 'student', 'admin']) {
  const cwd = path.resolve(e2e, '..', '..', `web-${name}`);
  const r = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'emulators', '--config', path.join(e2e, 'vite.e2e.config.mjs')], {
    cwd, stdio: 'inherit', env: { ...process.env, E2E_APP: name, VITE_FIREBASE_PROJECT_ID: PROJECT_ID, VITE_FIREBASE_STORAGE_BUCKET: `${PROJECT_ID}.appspot.com`, VITE_USE_EMULATORS: 'true' },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log(`built ${name}`);
}
