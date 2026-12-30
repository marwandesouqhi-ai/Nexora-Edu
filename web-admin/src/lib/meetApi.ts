import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

/** The platform's Google Meet account, as the owner console sees it. No token ever reaches the browser. */
export interface MeetStatus {
  available: boolean;
  configured: boolean;
  connected: boolean;
  accountEmail: string;
  connectedAtMs: number | null;
  lastCheckedMs: number | null;
  lastError: string;
  linkSource: string;
}

const call = <I, O>(name: string) => httpsCallable<I, O>(functions, name);

export const getMeetStatus = async (): Promise<MeetStatus> => (await call<void, MeetStatus>('meetStatus')()).data;

/** The consent link for the platform account. It expires in ten minutes and only the owner's own start works. */
export const startMeetConnect = async (): Promise<{ url: string }> => (await call<void, { url: string }>('meetOAuthStart')()).data;

/** Creates one real room now, so "connected" means "it works" and not "a green row". */
export const testMeetConnection = async (): Promise<{ ok: boolean; meetingUri: string; source: string }> =>
  (await call<void, { ok: boolean; meetingUri: string; source: string }>('meetTestConnection')()).data;

/** Forgets the stored refresh token on the server. */
export const disconnectMeet = async (): Promise<{ ok: boolean; removed: boolean }> =>
  (await call<void, { ok: boolean; removed: boolean }>('meetDisconnect')()).data;
