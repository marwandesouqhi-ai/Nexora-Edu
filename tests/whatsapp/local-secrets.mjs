// Throwaway values for the emulator only (functions/.secret.local, ignored by Git). Never the real tokens.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../functions/.secret.local');
const NAMES = ['WHATSAPP_TOKEN', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET'];

/** Reads the local values, adding the missing ones. The emulator must start (or restart) after they are created. */
export function localSecrets() {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const values = Object.fromEntries([...text.matchAll(/^([A-Z_]+)=(.*)$/gm)].map((m) => [m[1], m[2].trim()]));
  const missing = NAMES.filter((n) => !values[n]);
  for (const n of missing) values[n] = n === 'WHATSAPP_PHONE_NUMBER_ID' ? '1561549483704432' : `local-${randomBytes(12).toString('hex')}`;
  if (missing.length) writeFileSync(file, `${text.trim() ? `${text.trimEnd()}\n` : ''}${missing.map((n) => `${n}=${values[n]}`).join('\n')}\n`);
  return values;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  localSecrets();
  console.log('functions/.secret.local is ready (emulator values only).');
}
