import { useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DocumentSnapshot } from 'firebase/firestore';
import {
  fetchAllPlatformAds,
  fetchAllStaff,
  fetchAllWorkspaceSummaries,
  fetchAllWorkspaces,
  fetchOwnerOverview,
  fetchSecurityLogsPage,
  fetchStudentCountsByTeacher,
  fetchSupportTicketsPage,
  fetchTeacherContactsByUid,
} from '../lib/firestoreApi';
import type { AdminPermissionKey, AdminPermissions, SecurityLog } from '../types/models';
import type { AdminPage } from './pageTypes';

const STALE = 2 * 60 * 1000;

export interface AdminAccessContext {
  isSuperAdmin: boolean;
  permissions?: AdminPermissions | null;
}

/** Lazy page-scoped platform data permitted for the signed-in owner or admin team member. */
export function useOwnerData(access?: AdminAccessContext, activePage: AdminPage = 'overview') {
  const qc = useQueryClient();
  const isSuper = access?.isSuperAdmin !== false;
  const can = (k: AdminPermissionKey) => isSuper || Boolean(access?.permissions?.[k]);

  const [extraLogs, setExtraLogs] = useState<SecurityLog[]>([]);
  const [logCursor, setLogCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMoreSecurityLogs, setHasMoreSecurityLogs] = useState(false);

  const needWorkspaces =
    ['overview', 'teachers', 'payouts', 'students', 'status', 'reports', 'broadcasts', 'support', 'billing'].includes(
      activePage
    ) &&
    (can('canManageTeachers') ||
      can('canManageBilling') ||
      can('canViewOverview') ||
      can('canViewReports') ||
      can('canViewStatus') ||
      can('canSendBroadcasts') ||
      can('canManageSupport') ||
      can('canViewStudents'));



  // Tickets & security logs are also used by header notification bell
  const needTickets = can('canManageSupport') || can('canViewOverview') || can('canViewStatus');
  const needSecurity = can('canViewSecurity');

  const needStaff =
    ['overview', 'teachers', 'support', 'assistants'].includes(activePage) &&
    (can('canManageSupport') || can('canManageTeachers') || can('canViewOverview'));

  const needOverview =
    ['overview', 'reports', 'students'].includes(activePage) && (can('canViewOverview') || can('canViewReports'));

  const needAds = ['overview', 'ads'].includes(activePage) && (can('canManageAds') || can('canViewOverview'));

  const needCounts =
    ['overview', 'teachers', 'students', 'reports'].includes(activePage) &&
    (can('canViewStudents') || can('canManageTeachers') || can('canViewOverview') || can('canViewReports'));

  const needTeacherContacts =
    ['overview', 'teachers', 'reports'].includes(activePage) &&
    (can('canManageTeachers') || can('canViewOverview') || can('canViewReports') || can('canManageBilling'));

  const needSummaries =
    activePage === 'status' && (can('canViewStatus') || can('canViewOverview'));

  const workspaces = useQuery({
    queryKey: ['owner', 'workspaces'],
    queryFn: fetchAllWorkspaces,
    enabled: needWorkspaces,
    staleTime: STALE,
  });


  const tickets = useInfiniteQuery({
    queryKey: ['owner', 'tickets'],
    queryFn: ({ pageParam }) => fetchSupportTicketsPage(pageParam),
    initialPageParam: null as DocumentSnapshot | null,
    getNextPageParam: (last) => (last.hasMore ? last.lastVisible : null),
    enabled: needTickets,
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
    queryFn: async () => {
      const page = await fetchSecurityLogsPage(null, 25);
      setLogCursor(page.lastVisible);
      setHasMoreSecurityLogs(page.hasMore);
      setExtraLogs([]);
      return page.items;
    },
    enabled: needSecurity,
    staleTime: STALE,
  });
  const workspaceSummaries = useQuery({
    queryKey: ['owner', 'workspaceSummaries'],
    queryFn: fetchAllWorkspaceSummaries,
    enabled: needSummaries,
    staleTime: STALE,
  });

  const ownerUids = (workspaces.data ?? []).map((w) => w.ownerUid).filter((u): u is string => Boolean(u));
  const liveCounts = activePage === 'students';
  const counts = useQuery({
    queryKey: ['owner', 'studentCounts', liveCounts, ownerUids.join(',')],
    queryFn: () => fetchStudentCountsByTeacher(ownerUids, workspaces.data ?? [], liveCounts),
    enabled: needCounts && ownerUids.length > 0,
    staleTime: STALE,
  });
  const teacherContacts = useQuery({
    queryKey: ['owner', 'teacherContacts', ownerUids.join(',')],
    queryFn: () => fetchTeacherContactsByUid(ownerUids),
    enabled: needTeacherContacts && ownerUids.length > 0,
    staleTime: 60 * 60 * 1000, // one read per teacher, and contacts rarely change
    gcTime: 60 * 60 * 1000,
  });


  const allTickets = useMemo(() => (tickets.data?.pages ?? []).flatMap((p) => p.items), [tickets.data]);

  const mergedLogs = useMemo(() => {
    const map = new Map<string, SecurityLog>();
    (securityLogs.data ?? []).forEach((l) => map.set(l.id, l));
    extraLogs.forEach((l) => map.set(l.id, l));
    return Array.from(map.values());
  }, [securityLogs.data, extraLogs]);


  const loadMoreSecurityLogs = async () => {
    if (!logCursor) return;
    const page = await fetchSecurityLogsPage(logCursor, 25);
    setExtraLogs((prev) => [...prev, ...page.items]);
    setLogCursor(page.lastVisible);
    setHasMoreSecurityLogs(page.hasMore);
  };

  const enabledQueries = [
    workspaces,
    tickets,
    staff,
    overview,
    counts,
    teacherContacts,
    ads,
    securityLogs,
    workspaceSummaries,
  ];
  const errors = enabledQueries.map((q) => q.error).filter(Boolean) as Error[];

  return {
    workspaces: workspaces.data ?? [],
    tickets: allTickets,
    hasMoreTickets: tickets.hasNextPage,
    loadingMoreTickets: tickets.isFetchingNextPage,
    loadMoreTickets: () => tickets.fetchNextPage(),
    staff: staff.data ?? [],
    overview: overview.data,
    ads: ads.data ?? [],
    securityLogs: mergedLogs,
    hasMoreSecurityLogs,
    loadMoreSecurityLogs,
    workspaceSummaries: workspaceSummaries.data ?? {},
    studentCounts: counts.data ?? {},
    teacherContacts: teacherContacts.data ?? {},
    loading: [workspaces, tickets, staff, overview].some(
      (q) => q.isLoading && q.fetchStatus !== 'idle'
    ),
    fetching: enabledQueries.some((q) => q.isFetching),
    error: errors[0]?.message ?? null,
    refresh: () => qc.invalidateQueries({ queryKey: ['owner'] }),
  };
}

export type OwnerData = ReturnType<typeof useOwnerData>;
