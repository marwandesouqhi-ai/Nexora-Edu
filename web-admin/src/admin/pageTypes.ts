import type { PlatformPayment, PlatformPlan, SupportTicket, TeacherWorkspace } from '../types/models';
import type { OwnerData } from './useOwnerData';

export type AdminPage =
  | 'overview'
  | 'teachers'
  | 'plans'
  | 'payments'
  | 'requests'
  | 'marketplace'
  | 'transactions'
  | 'payouts'
  | 'students'
  | 'ads'
  | 'broadcasts'
  | 'team'
  | 'support'
  | 'inbox'
  | 'assistants'
  | 'security'
  | 'status'
  | 'automations'
  | 'landing'
  | 'reports';

export interface PageProps {
  data: OwnerData;
  ownerUid: string;
  isDark: boolean;
  search: string;
  go: (page: AdminPage, search?: string) => void;
  notify: (message: string, tone?: 'ok' | 'err') => void;
  openPayment: (workspaceCode?: string) => void;
  openInvoice: (payment: PlatformPayment) => void;
  openPlan: (plan?: PlatformPlan) => void;
  openReply: (ticket: SupportTicket) => void;
  inspect: (ws: TeacherWorkspace) => void;
  canExport: boolean;
  canInspect: boolean;
  /** May answer support mail (the owner, or a member with canReplyInbox). */
  canReplyInbox: boolean;
}
