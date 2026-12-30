import type { SupportTicket, TeacherWorkspace } from '../types/models';
import type { OwnerData } from './useOwnerData';

export type AdminPage =
  | 'overview'
  | 'teachers'
  | 'marketplace'
  | 'transactions'
  | 'billing'
  | 'payouts'
  | 'students'
  | 'ads'
  | 'broadcasts'
  | 'team'
  | 'support'
  | 'inbox'
  | 'whatsapp'
  | 'assistants'
  | 'security'
  | 'devices'
  | 'account_security'
  | 'status'
  | 'automations'
  | 'meet'
  | 'storage'
  | 'landing'
  | 'reports';

/** A chat to open in the WhatsApp inbox, e.g. from a support ticket. */
export interface WhatsAppTarget {
  phone: string;
  name?: string;
  role?: 'student' | 'teacher';
  ticketId?: string;
}

export interface PageProps {
  data: OwnerData;
  ownerUid: string;
  isDark: boolean;
  search: string;
  go: (page: AdminPage, search?: string) => void;
  notify: (message: string, tone?: 'ok' | 'err') => void;
  openReply: (ticket: SupportTicket) => void;
  /** Opens the WhatsApp inbox on this phone. */
  openWhatsApp: (target: WhatsAppTarget) => void;
  inspect: (ws: TeacherWorkspace) => void;
  canExport: boolean;
  canInspect: boolean;
  /** May answer support mail (the owner, or a member with canReplyInbox). */
  canReplyInbox: boolean;
}
