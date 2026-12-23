import { DATABASE_ID, EMU, PROJECT_ID } from './env.mjs';

/** Wipes the emulators, so no test account or record outlives the run. */
export default async function globalTeardown() {
  if (process.env.E2E_KEEP_DATA) return;
  const h = { method: 'DELETE', headers: { authorization: 'Bearer owner' } };
  await fetch(`http://${EMU.auth}/emulator/v1/projects/${PROJECT_ID}/accounts`, h);
  await fetch(`http://${EMU.firestore}/emulator/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`, h);
}
