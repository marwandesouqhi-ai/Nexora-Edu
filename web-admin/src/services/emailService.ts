import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';

export interface TeacherWelcomeEmailData {
  teacherName: string;
  planName: string;
  maxStudents: string;
  portalUrl: string;
}

export interface PlanUpgradedEmailData {
  teacherName: string;
  planName: string;
  expiryDate: string;
  maxStudents: string;
  maxAssistants: string;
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
  plan_upgraded: PlanUpgradedEmailData;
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

export function sendTeacherWelcomeEmail(
  to: string,
  data: TeacherWelcomeEmailData
): Promise<string> {
  return queueTemplatedEmail(to, 'teacher_welcome', data);
}

export function sendPlanUpgradedEmail(
  to: string,
  data: PlanUpgradedEmailData
): Promise<string> {
  return queueTemplatedEmail(to, 'plan_upgraded', data);
}

export function sendAssistantInviteEmail(
  to: string,
  data: AssistantInviteEmailData
): Promise<string> {
  return queueTemplatedEmail(to, 'assistant_invite', data);
}

export function sendPasswordResetEmail(
  to: string,
  data: PasswordResetEmailData
): Promise<string> {
  return queueTemplatedEmail(to, 'password_reset', data);
}
