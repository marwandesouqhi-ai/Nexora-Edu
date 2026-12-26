import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { connectStorageEmulator, getDownloadURL, getStorage, ref } from 'firebase/storage';
import { app, auth, db, functions } from './firebase';

const storage = getStorage(app);
if (import.meta.env.VITE_USE_EMULATORS === 'true') connectStorageEmulator(storage, '127.0.0.1', 9199);

export type WhatsAppRole = 'student' | 'teacher' | 'unknown';
export type WhatsAppFilter = 'all' | 'unread' | WhatsAppRole;

export interface WhatsAppConversation {
  /** E.164 digits without "+", or a WhatsApp user id when the person hides their number. */
  id: string;
  phone: string;
  lastMessage?: string;
  lastTimestamp?: Timestamp | null;
  lastDirection?: 'in' | 'out';
  lastInboundAt?: Timestamp | null;
  unreadCount?: number;
  senderName?: string;
  waProfileName?: string;
  senderRole?: WhatsAppRole;
  senderRelation?: 'guardian' | null;
  linkedUserId?: string | null;
  linkedTeacherId?: string | null;
  linkedTeacherName?: string | null;
  ticketId?: string | null;
}

export interface WhatsAppMessage {
  id: string;
  direction: 'in' | 'out';
  type: string;
  text: string;
  templateName?: string | null;
  mediaPath?: string | null;
  mimeType?: string | null;
  mediaStatus?: 'pending' | 'stored' | 'failed' | 'deleted';
  fileName?: string | null;
  location?: { latitude: number; longitude: number; name: string; address: string };
  timestamp?: Timestamp | null;
  status: 'received' | 'sending' | 'unknown' | 'sent' | 'delivered' | 'read' | 'failed';
  errorCode?: number | null;
  errorText?: string | null;
  errorDetails?: string | null;
}

export interface WhatsAppTemplate {
  name: string;
  language: string;
  category: string;
  header: string;
  body: string;
  footer: string;
  headerParams: string[];
  bodyParams: string[];
  supported: boolean;
}

export interface WhatsAppStatus {
  graphVersion: string;
  phone: string | null;
  displayName: string | null;
  quality: string | null;
  phoneError: string | null;
  webhookVerifiedAt: number | null;
  lastWebhookAt: number | null;
  templates: WhatsAppTemplate[];
  templatesError: string | null;
}

const conversations = collection(db, 'whatsapp_conversations');

export function watchConversations(
  filter: WhatsAppFilter,
  max: number,
  onData: (rows: WhatsAppConversation[]) => void,
  onError: (e: Error) => void
) {
  const q =
    filter === 'all'
      ? query(conversations, orderBy('lastTimestamp', 'desc'), limit(max))
      : filter === 'unread'
        ? query(conversations, where('unreadCount', '>', 0), orderBy('unreadCount', 'desc'), limit(max))
        : query(conversations, where('senderRole', '==', filter), orderBy('lastTimestamp', 'desc'), limit(max));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ ...(d.data() as Omit<WhatsAppConversation, 'id'>), id: d.id }));
      if (filter === 'unread') rows.sort((a, b) => (b.lastTimestamp?.toMillis() ?? 0) - (a.lastTimestamp?.toMillis() ?? 0));
      onData(rows);
    },
    onError
  );
}

export function watchConversation(id: string, onData: (row: WhatsAppConversation | null) => void, onError: (e: Error) => void) {
  return onSnapshot(
    doc(conversations, id),
    (d) => onData(d.exists() ? { ...(d.data() as Omit<WhatsAppConversation, 'id'>), id: d.id } : null),
    onError
  );
}

/** Newest `max` messages, oldest first. */
export function watchMessages(id: string, max: number, onData: (rows: WhatsAppMessage[]) => void, onError: (e: Error) => void) {
  return onSnapshot(
    query(collection(conversations, id, 'messages'), orderBy('timestamp', 'desc'), limit(max)),
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as Omit<WhatsAppMessage, 'id'>), id: d.id })).reverse()),
    onError
  );
}

export const markConversationRead = (id: string) => updateDoc(doc(conversations, id), { unreadCount: 0 });

export interface SendWhatsAppInput {
  phone: string;
  text?: string;
  templateName?: string;
  language?: string;
  params?: string[];
  ticketId?: string | null;
}
export const sendWhatsAppMessage = (input: SendWhatsAppInput) =>
  httpsCallable<SendWhatsAppInput, { messageId: string }>(functions, 'sendWhatsappMessage')(input).then((r) => r.data);

export async function fetchWhatsAppStatus(fresh = false): Promise<WhatsAppStatus> {
  const { data } = await httpsCallable<{ fresh: boolean }, WhatsAppStatus & { claimsChanged: boolean }>(functions, 'getWhatsappStatus')({ fresh });
  // the server has just allowed this account to open received files: pick that up in the sign-in token
  if (data.claimsChanged) await auth.currentUser?.getIdToken(true);
  return data;
}

const mediaUrls = new Map<string, Promise<string>>();
let tokenRefresh: Promise<unknown> | null = null;
export function whatsAppMediaUrl(path: string): Promise<string> {
  let url = mediaUrls.get(path);
  if (!url) {
    url = getDownloadURL(ref(storage, path)).catch(async () => {
      // a token issued before the permission was granted: refresh it once, then try again
      tokenRefresh ??= auth.currentUser?.getIdToken(true) ?? Promise.resolve();
      await tokenRefresh;
      return getDownloadURL(ref(storage, path));
    });
    mediaUrls.set(path, url);
    url.catch(() => {
      mediaUrls.delete(path);
      tokenRefresh = null;
    });
  }
  return url;
}
