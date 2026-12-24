import { isTestRecord } from '../../seo/public-text.mjs';
import type { BillingCycle, PublicOffering } from '../types/marketplace';

/** The parts of an open group that the directory card needs. */
export type OfferingSummary = Pick<
  PublicOffering,
  'teacherId' | 'deliveryMode' | 'billingCycle' | 'price' | 'onlinePrice' | 'offlinePrice' | 'locationLabel'
>;
export type StudyMode = 'ONLINE' | 'OFFLINE';

export const publicOnly = <T extends object>(rows: T[]): T[] => rows.filter((r) => !isTestRecord(r));

/** What each way of joining a group costs, the same numbers the teacher's page shows. */
function prices(o: OfferingSummary): Array<{ mode: StudyMode; price: number }> {
  if (o.deliveryMode === 'ONLINE' || o.deliveryMode === 'OFFLINE') return [{ mode: o.deliveryMode, price: o.price }];
  if (!o.onlinePrice && !o.offlinePrice) return [{ mode: 'ONLINE', price: o.price }, { mode: 'OFFLINE', price: o.price }];
  return [
    { mode: 'ONLINE', price: o.onlinePrice ?? o.price },
    { mode: 'OFFLINE', price: o.offlinePrice ?? o.price },
  ];
}

/** The lowest price among open groups, or null when no group has one. */
export function startingPrice(
  offerings: OfferingSummary[],
  mode?: StudyMode
): { amount: number; cycle: BillingCycle } | null {
  let best: { amount: number; cycle: BillingCycle } | null = null;
  for (const o of offerings) {
    for (const p of prices(o)) {
      if ((mode && p.mode !== mode) || !(p.price > 0)) continue;
      if (!best || p.price < best.amount) best = { amount: p.price, cycle: o.billingCycle };
    }
  }
  return best;
}

const PROVIDERS: Array<[RegExp, string]> = [
  [/jitsi|جيتسي/i, 'Jitsi'],
  [/zoom|زووم/i, 'Zoom'],
  [/google\s*meet|جوجل ميت/i, 'Google Meet'],
  [/youtube|يوتيوب/i, 'YouTube'],
];

/** The live-lesson badge: the provider when the open groups name exactly one, otherwise a neutral label. */
export function onlineLabel(offerings: OfferingSummary[]): string {
  const text = offerings.filter((o) => o.deliveryMode !== 'OFFLINE').map((o) => o.locationLabel || '').join(' ');
  const found = PROVIDERS.filter(([re]) => re.test(text));
  return found.length === 1 ? `أونلاين (${found[0][1]})` : 'بث مباشر أونلاين';
}
