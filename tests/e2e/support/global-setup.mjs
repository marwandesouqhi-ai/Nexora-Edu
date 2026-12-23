import { EMU, PROJECT_ID } from './env.mjs';

/** Refuses to run unless all four local emulators answer. */
export default async function globalSetup() {
  for (const [name, host] of Object.entries(EMU)) {
    const ok = await fetch(`http://${host}/`).then(() => true).catch(() => false);
    if (!ok) throw new Error(`The ${name} emulator is not running on ${host}. Use "npm run test:e2e" (project ${PROJECT_ID}).`);
  }
  const { db } = await import('./backend.mjs');
  await db.doc('platform_settings/marketplace').set({
    platformFeePerStudent: 10, platformFeePercent: 0, feeType: 'FIXED', currency: 'EGP', feeMode: 'ADD_TO_PRICE', gatewayEnabled: false, gatewayProvider: 'NONE',
    offlineCommissionLimit: 500, vodafoneCash: '01000000000', instapay: 'e2e@instapay', manualPaymentInstructions: 'e2e',
  });
}
