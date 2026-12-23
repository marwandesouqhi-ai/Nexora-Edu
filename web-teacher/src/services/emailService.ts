import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';

export interface TeacherWelcomeEmailData {
  teacherName: string;
  portalUrl: string;
}

export interface AssistantInviteEmailData {
  assistantName: string;
  teacherName: string;
  email: string;
  loginUrl: string;
}

export interface PasswordResetEmailData {
  userName: string;
  resetLink: string;
  expiryMinutes: string;
}

export interface EmailTemplateMap {
  teacher_welcome: TeacherWelcomeEmailData;
  assistant_invite: AssistantInviteEmailData;
  password_reset: PasswordResetEmailData;
}

export type EmailTemplateName = keyof EmailTemplateMap;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeTemplateData(data: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === 'string') {
      out[key] = value.trim().slice(0, 500);
    }
  }
  return out;
}

/**
 * Queues a templated email in the `mail` collection processed by
 * Firebase's official "Trigger Email from Firestore" extension.
 */
export async function queueTemplatedEmail<K extends EmailTemplateName>(
  to: string,
  templateName: K,
  data: EmailTemplateMap[K]
): Promise<string> {
  const normalizedTo = to.trim().toLowerCase();
  if (!EMAIL_RE.test(normalizedTo) || normalizedTo.length > 160) {
    throw new Error('البريد الإلكتروني المستلم غير صالح.');
  }

  const cleanData = sanitizeTemplateData(data as unknown as Record<string, string>);
  const ref = await addDoc(collection(db, 'mail'), {
    to: normalizedTo,
    template: {
      name: templateName,
      data: cleanData,
    },
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

/**
 * Disabled to conserve Sender Quota. Welcome & invite messages are shown in-app instead.
 */
export function sendTeacherWelcomeEmail(
  _to: string,
  _data: TeacherWelcomeEmailData
): Promise<string> {
  return Promise.resolve('');
}

/**
 * Disabled to conserve Sender Quota. Assistant onboarding details are shown in-app instead.
 */
export function sendAssistantInviteEmail(
  _to: string,
  _data: AssistantInviteEmailData
): Promise<string> {
  return Promise.resolve('');
}
