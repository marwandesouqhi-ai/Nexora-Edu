import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

/** What the server says about the platform's Google account. No secret is ever returned. */
export interface MeetStatus {
  available: boolean;
  configured: boolean;
  connected: boolean;
  /** Only the platform owner gets the address; teachers get an empty string. */
  accountEmail: string;
  connectedAtMs: number | null;
  lastCheckedMs: number | null;
  lastError: string;
  linkSource: string;
}

export interface CreateMeetLessonInput {
  teacherId?: string;
  title: string;
  groupId: string;
  type: 'LIVE' | 'RECORDED';
  startsAtMs: number | null;
  durationMinutes: number;
  notes?: string;
  requiresActiveSubscription: boolean;
  isPublished: boolean;
}

export interface MeetLesson {
  lessonId: string;
  url: string;
  meetingCode?: string;
  source?: string;
}

const call = <I, O>(name: string) => httpsCallable<I, O>(functions, name);

/** Is Google Meet switched on for the platform right now? */
export const getMeetStatus = async (): Promise<MeetStatus> => (await call<void, MeetStatus>('meetStatus')()).data;

/** Makes the room and the lesson together, so a lesson never exists without its link. */
export const createMeetLesson = async (input: CreateMeetLessonInput): Promise<MeetLesson> =>
  (await call<CreateMeetLessonInput, MeetLesson>('createMeetLesson')(input)).data;

/** Gives an existing lesson a room (or a fresh one when force is true). */
export const attachMeetLink = async (lessonId: string, force = false): Promise<MeetLesson> =>
  (await call<{ lessonId: string; force: boolean }, MeetLesson>('attachMeetLink')({ lessonId, force })).data;
