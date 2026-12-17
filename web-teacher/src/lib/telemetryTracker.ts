import { doc, increment, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';

const FLUSH_INTERVAL_MS = 60_000;

const pendingReads = new Map<string, number>();
const telemetryEnabled = new Map<string, boolean>();
let flushTimer: number | null = null;

/**
 * Enable or disable read-telemetry flushing for a workspace.
 * Only active for the owning Teacher (disabled for QR-only assistants and Owner inspection).
 */
export function setTelemetryTeacher(teacherId: string | null, enabled: boolean): void {
  if (!teacherId) return;
  telemetryEnabled.set(teacherId, enabled);
}

/**
 * Queue read counts in memory and flush at most once every 60 seconds in a single merge write
 * to `workspace_summaries/{teacherId}` so monitoring never inflates Firestore write quota.
 */
export function trackWorkspaceReads(teacherId: string, count: number): void {
  if (!teacherId || count <= 0 || telemetryEnabled.get(teacherId) !== true) return;
  pendingReads.set(teacherId, (pendingReads.get(teacherId) ?? 0) + count);
  if (flushTimer === null && typeof window !== 'undefined') {
    flushTimer = window.setTimeout(() => {
      flushTimer = null;
      void flushWorkspaceReads(teacherId);
    }, FLUSH_INTERVAL_MS);
  }
}

export async function flushWorkspaceReads(teacherId?: string): Promise<void> {
  if (flushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(flushTimer);
    flushTimer = null;
  }
  const targets = teacherId ? [teacherId] : Array.from(pendingReads.keys());
  await Promise.all(
    targets.map(async (tid) => {
      if (telemetryEnabled.get(tid) !== true) {
        pendingReads.delete(tid);
        return;
      }
      const delta = pendingReads.get(tid) ?? 0;
      if (delta <= 0) return;
      pendingReads.delete(tid);
      try {
        await setDoc(
          doc(db, 'workspace_summaries', tid),
          {
            teacherId: tid,
            readsCount: increment(delta),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch {
        // Best-effort telemetry: never surface background flush errors to users.
      }
    })
  );
}

export function installTelemetryFlushListeners(teacherId: string): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const onVis = () => {
    if (document.hidden) void flushWorkspaceReads(teacherId);
  };
  document.addEventListener('visibilitychange', onVis);
  return () => {
    document.removeEventListener('visibilitychange', onVis);
    void flushWorkspaceReads(teacherId);
  };
}
