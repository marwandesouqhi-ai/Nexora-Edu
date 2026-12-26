import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

/** Storage sizes and cleanup: functions/storageCleanup.js, for the owner only. */
export type CleanKind = 'receipts' | 'whatsapp';
/** MUST match AGES in functions/storageCleanup.js. */
export const AGES = [7, 14, 30, 90] as const;
export type Age = (typeof AGES)[number];
export interface Size {
  files: number;
  bytes: number;
}
export interface StorageReport {
  kinds: Record<'materials' | 'exam_files' | 'avatars' | 'ads' | 'other', Size> & {
    receipts: Size & { waiting: number; older: Record<Age, Size> };
    whatsapp: Size & { older: Record<Age, Size> };
  };
  partial: boolean;
  runs: { id: string; kind: CleanKind; days: number; byName: string; deleted: number; bytes: number; at: number | null }[];
}
interface CleanStep {
  deleted: number;
  bytes: number;
  failed: number;
  cursor: string | null;
}

const TIMEOUT = { timeout: 180_000 };
export const fetchStorageReport = async () => (await httpsCallable<void, StorageReport>(functions, 'storageReport', TIMEOUT)()).data;

/** Cleans page by page and reports the total after each, so a long cleanup shows that it moves. */
export async function cleanStorage(kind: CleanKind, days: Age, onProgress: (deleted: number) => void) {
  const step = httpsCallable<{ kind: CleanKind; days: Age; runId: string; cursor: string | null }, CleanStep>(functions, 'cleanStorage', TIMEOUT);
  const runId = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  const total = { deleted: 0, bytes: 0, failed: 0 };
  let cursor: string | null = null;
  do {
    const { data }: { data: CleanStep } = await step({ kind, days, runId, cursor });
    total.deleted += data.deleted;
    total.bytes += data.bytes;
    total.failed += data.failed;
    cursor = data.cursor;
    onProgress(total.deleted);
  } while (cursor);
  return total;
}
