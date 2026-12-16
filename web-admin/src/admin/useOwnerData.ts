import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchAllPlatformAds,
  fetchAllStaff,
  fetchAllWorkspaces,
  fetchOwnerOverview,
  fetchPlanRequests,
  fetchPlans,
  fetchPlatformPayments,
  fetchSecurityLogs,
  fetchStudentCountsByTeacher,
  fetchSupportTickets,
} from '../lib/firestoreApi';
import type { AdminPermissionKey, AdminPermissions } from '../types/models';

const STALE = 60 * 1000;

export interface AdminAccessContext {
  isSuperAdmin: boolean;
  permissions?: AdminPermissions | null;
}

/** All platform data permitted for the signed-in owner or admin team member. */
export function useOwnerData(access?: AdminAccessContext) {
  const qc = useQueryClient();
  const isSuper = access?.isSuperAdmin !== false;
  const can = (k: AdminPermissionKey) => isSuper || Boolean(access?.permissions?.[k]);

  const needWorkspaces =
    can('canManageTeachers') ||
    can('canManageBilling') ||
    can('canViewOverview') ||
    can('canViewReports') ||
    can('canViewStatus') ||
    can('canSendBroadcasts') ||
    can('canManageSupport') ||
    can('canViewStudents');
  const needPlans =
    can('canManageBilling') || can('canViewOverview') || can('canViewReports') || can('canSendBroadcasts');
  const needPayments = can('canManageBilling') || can('canViewOverview') || can('canViewReports');
  const needRequests = can('canManageBilling') || can('canViewOverview') || can('canViewStatus');
  const needTickets = can('canManageSupport') || can('canViewOverview') || can('canViewStatus');
  const needStaff = can('canManageSupport') || can('canManageTeachers') || can('canViewOverview');
  const needOverview = can('canViewOverview') || can('canViewReports');
  const needAds = can('canManageAds') || can('canViewOverview');
  const needSecurity = can('canViewSecurity');
  const needCounts =
    can('canViewStudents') || can('canManageTeachers') || can('canViewOverview') || can('canViewReports');

  const workspaces = useQuery({
    queryKey: ['owner', 'workspaces'],
    queryFn: fetchAllWorkspaces,
    enabled: needWorkspaces,
    staleTime: STALE,
  });
  const plans = useQuery({
    queryKey: ['owner', 'plans'],
    queryFn: fetchPlans,
    enabled: needPlans,
    staleTime: STALE,
  });
  const payments = useQuery({
    queryKey: ['owner', 'payments'],
    queryFn: fetchPlatformPayments,
    enabled: needPayments,
    staleTime: STALE,
  });
  const tickets = useQuery({
    queryKey: ['owner', 'tickets'],
    queryFn: () => fetchSupportTickets(),
    enabled: needTickets,
    staleTime: STALE,
  });
  const planRequests = useQuery({
    queryKey: ['owner', 'planRequests'],
    queryFn: () => fetchPlanRequests(),
    enabled: needRequests,
    staleTime: STALE,
  });
  const staff = useQuery({
    queryKey: ['owner', 'staff'],
    queryFn: fetchAllStaff,
    enabled: needStaff,
    staleTime: STALE,
  });
  const overview = useQuery({
    queryKey: ['owner', 'overview'],
    queryFn: fetchOwnerOverview,
    enabled: needOverview,
    staleTime: STALE,
  });
  const ads = useQuery({
    queryKey: ['owner', 'ads'],
    queryFn: fetchAllPlatformAds,
    enabled: needAds,
    staleTime: STALE,
  });
  const securityLogs = useQuery({
    queryKey: ['owner', 'securityLogs'],
    queryFn: () => fetchSecurityLogs(200),
    enabled: needSecurity,
    staleTime: STALE,
  });

  const ownerUids = (workspaces.data ?? []).map((w) => w.ownerUid).filter((u): u is string => Boolean(u));
  const counts = useQuery({
    queryKey: ['owner', 'studentCounts', ownerUids.join(',')],
    queryFn: () => fetchStudentCountsByTeacher(ownerUids),
    enabled: needCounts && ownerUids.length > 0,
    staleTime: STALE,
  });

  const enabledQueries = [
    workspaces,
    plans,
    payments,
    tickets,
    staff,
    overview,
    counts,
    planRequests,
    ads,
    securityLogs,
  ];
  const errors = enabledQueries.map((q) => q.error).filter(Boolean) as Error[];

  return {
    workspaces: workspaces.data ?? [],
    plans: plans.data ?? [],
    payments: payments.data ?? [],
    tickets: tickets.data ?? [],
    planRequests: planRequests.data ?? [],
    staff: staff.data ?? [],
    overview: overview.data,
    ads: ads.data ?? [],
    securityLogs: securityLogs.data ?? [],
    studentCounts: counts.data ?? {},
    loading: [workspaces, plans, payments, tickets, staff, overview].some(
      (q) => q.isLoading && q.fetchStatus !== 'idle'
    ),
    fetching: enabledQueries.some((q) => q.isFetching),
    error: errors[0]?.message ?? null,
    refresh: () => qc.invalidateQueries({ queryKey: ['owner'] }),
  };
}

export type OwnerData = ReturnType<typeof useOwnerData>;
