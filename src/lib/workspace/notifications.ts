import type { SupabaseClient } from "@supabase/supabase-js";
import type { CurrentProfile } from "@/lib/auth/profile";
import {
  categoryLabel,
  fetchPendingApprovalsCount,
  VALID_APPROVAL_CATEGORIES,
  type ApprovalCategory,
} from "@/lib/workspace/approvals";
import {
  computeAttentionSummary,
  fetchOwnerOperationalAttentionCounts,
  getStartOfWitaDayIso,
  type FetchOwnerOperationalAttentionOptions,
  type UnifiedAttentionSummary,
} from "@/lib/workspace/attention";
import { toTaskDueDateString } from "@/lib/workspace/calendar";
import { getTodayWitaDate } from "@/lib/workspace/reports";
import type { TaskAgentSummary } from "@/lib/workspace/tasks";

export type NotificationKind =
  | "urgent_assigned"
  | "marked_urgent"
  | "task_completed";

export interface UrgentNotificationItem {
  id: string;
  recipient_user_id: string;
  recipient_agent_id: string | null;
  agent_name: string | null;
  agent_slug: string | null;
  task_id: string;
  task_title: string;
  task_status: string;
  task_due_at: string | null;
  project_id: string;
  project_name: string;
  kind: NotificationKind;
  title: string;
  body: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
  href: string;
}

export interface UrgentOverdueTaskItem {
  id: string;
  project_id: string;
  project_name: string;
  title: string;
  status: string;
  due_date: string;
  due_at: string;
  agent: TaskAgentSummary | null;
  href: string;
}

export interface PendingApprovalItem {
  id: string;
  title: string;
  category: string;
  category_label: string;
  created_at: string;
  agent_name: string | null;
  agent_slug: string | null;
  project_name: string | null;
  href: string;
}

export interface NotificationsData {
  todayWita: string;
  notifications: UrgentNotificationItem[];
  taskCompletions: UrgentNotificationItem[];
  unreadCount: number;
  unreadCompletionsCount: number;
  urgentOverdueTasks: UrgentOverdueTaskItem[];
  pendingApprovals: PendingApprovalItem[];
  pendingApprovalsCount: number;
  badgeCount: number;
  attention: UnifiedAttentionSummary;
}

export type MarkAllNotificationsScope = "all" | "task_completed";

export interface MarkAllNotificationsReadResult {
  scope: MarkAllNotificationsScope;
  markedCount: number;
  readAt: string;
  unreadCount: number;
  unreadCompletionsCount: number;
  pendingApprovalsCount: number;
  badgeCount: number;
  attention: UnifiedAttentionSummary;
}

interface RawNotificationRow {
  id: string;
  recipient_user_id: string;
  recipient_agent_id: string | null;
  task_id: string;
  project_id: string;
  kind: string;
  title: string;
  body: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
  project:
    | { id: string; name: string; status?: string | null; archived_at?: string | null }
    | Array<{
        id: string;
        name: string;
        status?: string | null;
        archived_at?: string | null;
      }>
    | null;
  agent: { id: string; name: string; slug?: string } | { id: string; name: string; slug?: string }[] | null;
  task:
    | { id: string; title: string; status: string; due_at: string | null }
    | Array<{ id: string; title: string; status: string; due_at: string | null }>
    | null;
}

interface RawOverdueUrgentTaskRow {
  id: string;
  project_id: string | null;
  agent_id: string;
  title: string;
  status: string;
  due_at: string | null;
  project:
    | { id: string; name: string; status?: string | null; archived_at?: string | null }
    | Array<{
        id: string;
        name: string;
        status?: string | null;
        archived_at?: string | null;
      }>
    | null;
  agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

interface RawPendingApprovalRow {
  id: string;
  title: string;
  category: string;
  created_at: string;
  agent: { name: string; slug: string } | { name: string; slug: string }[] | null;
  project: { name: string } | { name: string }[] | null;
}

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function mapNotificationRow(row: RawNotificationRow): UrgentNotificationItem {
  const project = pickSingle(row.project);
  const agent = pickSingle(row.agent);
  const task = pickSingle(row.task);
  const kind = row.kind as NotificationKind;
  return {
    id: row.id,
    recipient_user_id: row.recipient_user_id,
    recipient_agent_id: row.recipient_agent_id ?? null,
    agent_name: agent?.name ?? null,
    agent_slug: agent?.slug ?? null,
    task_id: row.task_id,
    task_title: task?.title ?? row.title,
    task_status: task?.status ?? "todo",
    task_due_at: task?.due_at ?? null,
    project_id: row.project_id,
    project_name: project?.name ?? "Proyek",
    kind,
    title: row.title,
    body: row.body,
    is_read: Boolean(row.is_read),
    read_at: row.read_at,
    created_at: row.created_at,
    href:
      kind === "task_completed"
        ? `/projects/${row.project_id}/board`
        : `/projects/${row.project_id}/tasks/${row.task_id}`,
  };
}

/**
 * Menghitung pemberitahuan belum dibaca yang dihitung ke badge lonceng:
 * hanya tugas selesai. Pemberitahuan tugas urgen tidak dihitung lagi sejak
 * menu Pemberitahuan Masuk dibuang (24 Des 2026); tugas urgen terlihat di
 * tab Tugas, dan agent tetap menerima pemberitahuannya lewat inbox.
 */
export async function fetchUnreadUrgentNotificationCount(
  supabase: SupabaseClient
): Promise<number> {
  const { count, error } = await supabase
    .from("urgent_notifications")
    .select("id", { count: "exact", head: true })
    .eq("kind", "task_completed")
    .eq("is_read", false);

  if (error || typeof count !== "number") {
    return 0;
  }
  return count;
}

/**
 * Menghitung jumlah notifikasi tugas selesai yang belum dibaca milik pengguna aktif
 * (RLS recipient_user_id = auth.uid()).
 */
export async function fetchUnreadTaskCompletionCount(
  supabase: SupabaseClient
): Promise<number> {
  const { count, error } = await supabase
    .from("urgent_notifications")
    .select("id", { count: "exact", head: true })
    .eq("kind", "task_completed")
    .eq("is_read", false);

  if (error || typeof count !== "number") {
    return 0;
  }
  return count;
}

/**
 * Menandai semua pemberitahuan yang belum dibaca milik pengguna aktif sebagai terbaca
 * dalam satu panggilan batch (tanpa query per item), lalu menghitung ulang badge lonceng
 * dan ringkasan perhatian sesuai definisi attention.ts.
 */
export async function markAllNotificationsRead(
  supabase: SupabaseClient,
  params: {
    userId: string;
    isOwner: boolean;
    scope?: MarkAllNotificationsScope;
  }
): Promise<{
  data: MarkAllNotificationsReadResult | null;
  error: string | null;
}> {
  const scope: MarkAllNotificationsScope =
    params.scope === "task_completed" ? "task_completed" : "all";
  const readAt = new Date().toISOString();

  let updateQuery = supabase
    .from("urgent_notifications")
    .update({ is_read: true, read_at: readAt }, { count: "exact" })
    .eq("recipient_user_id", params.userId)
    .eq("is_read", false);

  if (scope === "task_completed") {
    updateQuery = updateQuery.eq("kind", "task_completed");
  }

  const {
    data: updatedRows,
    count: updatedCount,
    error: updateError,
  } = await updateQuery.select("id");

  if (updateError) {
    return {
      data: null,
      error:
        updateError.message ||
        "Gagal menandai semua pemberitahuan sebagai terbaca.",
    };
  }

  const markedCount =
    typeof updatedCount === "number"
      ? updatedCount
      : Array.isArray(updatedRows)
        ? updatedRows.length
        : 0;

  let unreadCount = 0;
  let unreadCompletionsCount = 0;

  if (scope === "all") {
    unreadCount = await fetchUnreadUrgentNotificationCount(supabase);
    unreadCompletionsCount =
      unreadCount > 0 ? await fetchUnreadTaskCompletionCount(supabase) : 0;
  } else {
    const [nextUnread, nextCompletions] = await Promise.all([
      fetchUnreadUrgentNotificationCount(supabase),
      fetchUnreadTaskCompletionCount(supabase),
    ]);
    unreadCount = nextUnread;
    unreadCompletionsCount = Math.min(nextUnread, nextCompletions);
  }

  const summary = await fetchBellBadgeSummary(supabase, {
    isOwner: params.isOwner,
    userId: params.userId,
    preloadedUnreadNotifications: unreadCount,
  });

  return {
    data: {
      scope,
      markedCount,
      readAt,
      unreadCount: summary.unreadCount,
      unreadCompletionsCount,
      pendingApprovalsCount: summary.pendingApprovalsCount,
      badgeCount: summary.badgeCount,
      attention: summary.attention,
    },
    error: null,
  };
}

export interface FetchBellBadgeCountOptions
  extends FetchOwnerOperationalAttentionOptions {
  isOwner?: boolean;
  preloadedPendingApprovals?: number;
  preloadedUnreadNotifications?: number;
}

export interface BellBadgeSummary {
  badgeCount: number;
  unreadCount: number;
  unreadCompletionsCount: number;
  pendingApprovalsCount: number;
  attention: UnifiedAttentionSummary;
}

/**
 * Menghitung ringkasan badge lonceng dan persetujuan menunggu secara ringkas
 * tanpa memuat daftar panjang notifikasi atau pengajuan persetujuan.
 * Dipakai oleh polling ringan shell (/api/notifications?summary=1).
 */
export async function fetchBellBadgeSummary(
  supabase: SupabaseClient,
  options?: FetchBellBadgeCountOptions
): Promise<BellBadgeSummary> {
  const isOwner = Boolean(options?.isOwner);

  const [storedUnread, unreadCompletions, pendingApprovals, operational] = await Promise.all([
    typeof options?.preloadedUnreadNotifications === "number"
      ? Promise.resolve(options.preloadedUnreadNotifications)
      : fetchUnreadUrgentNotificationCount(supabase),
    fetchUnreadTaskCompletionCount(supabase),
    typeof options?.preloadedPendingApprovals === "number"
      ? Promise.resolve(options.preloadedPendingApprovals)
      : fetchPendingApprovalsCount(supabase),
    isOwner
      ? fetchOwnerOperationalAttentionCounts(supabase, options)
      : Promise.resolve({
          overdueTasks: 0,
          reportBlockers: 0,
          offlineAgents: 0,
          recentErrors24h: 0,
        }),
  ]);

  const attention = computeAttentionSummary({
    pendingApprovals,
    overdueTasks: operational.overdueTasks,
    reportBlockers: operational.reportBlockers,
    offlineAgents: operational.offlineAgents,
    recentErrors24h: operational.recentErrors24h,
    unreadNotifications: storedUnread,
  });

  return {
    badgeCount: attention.bell_badge_total,
    unreadCount: storedUnread,
    unreadCompletionsCount: Math.min(storedUnread, unreadCompletions),
    pendingApprovalsCount: pendingApprovals,
    attention,
  };
}

/**
 * Menghitung angka badge gabungan pada lonceng notifikasi dan menu Aktivitas
 * menggunakan definisi tunggal MuseOS (src/lib/workspace/attention.ts):
 * badge lonceng = Perlu Keputusanmu + Butuh Perhatian.
 */
export async function fetchBellBadgeCount(
  supabase: SupabaseClient,
  options?: FetchBellBadgeCountOptions
): Promise<number> {
  const summary = await fetchBellBadgeSummary(supabase, options);
  return summary.badgeCount;
}

const NOTIFICATION_ROW_SELECT = `
  id,
  recipient_user_id,
  recipient_agent_id,
  task_id,
  project_id,
  kind,
  title,
  body,
  is_read,
  read_at,
  created_at,
  project:projects!urgent_notifications_project_id_fkey(id, name),
  agent:agents!urgent_notifications_recipient_agent_id_fkey(id, name, slug),
  task:tasks!urgent_notifications_task_id_fkey(id, title, status, due_at)
`;

/**
 * Memuat notifikasi tersimpan milik pengguna aktif (urgen dan tugas selesai),
 * daftar "Urgen Lewat Tenggat", dan daftar "Menunggu Persetujuan" yang dihitung
 * langsung sesuai RLS pengguna aktif.
 */
export async function fetchNotificationsData(
  supabase: SupabaseClient,
  profile: CurrentProfile
): Promise<{ data: NotificationsData; error: string | null }> {
  const todayWita = getTodayWitaDate();
  const todayStartIso = getStartOfWitaDayIso(todayWita);

  let overdueQuery = supabase
    .from("tasks")
    .select(
      `
      id,
      project_id,
      agent_id,
      title,
      status,
      due_at,
      project:projects!tasks_project_id_fkey(id, name, status, archived_at),
      agent:agents!tasks_agent_id_fkey(id, slug, name, brand_color)
    `
    )
    .eq("priority", "urgent")
    .neq("status", "done")
    .not("project_id", "is", null)
    .is("archived_at", null)
    .not("due_at", "is", null)
    .lt("due_at", todayStartIso)
    .order("due_at", { ascending: true })
    .limit(200);

  if (profile.role === "operator" && profile.agent_id) {
    overdueQuery = overdueQuery.eq("agent_id", profile.agent_id);
  }

  const pendingApprovalsPromise = supabase
    .from("approvals")
    .select(
      `
      id,
      title,
      category,
      created_at,
      agent:agents!approvals_agent_id_fkey(name, slug),
      project:projects!approvals_project_id_fkey(name)
    `,
      { count: "exact" }
    )
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(20)
    .then(
      (res) => res,
      () => ({ data: null, count: 0, error: { message: "approvals query failed" } })
    );

  const [
    notifRes,
    completionsRes,
    unreadCount,
    unreadCompletionsCount,
    overdueRes,
    approvalsRes,
    operationalAttention,
  ] = await Promise.all([
      supabase
        .from("urgent_notifications")
        .select(NOTIFICATION_ROW_SELECT)
        .in("kind", ["urgent_assigned", "marked_urgent"])
        .order("is_read", { ascending: true })
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("urgent_notifications")
        .select(NOTIFICATION_ROW_SELECT)
        .eq("kind", "task_completed")
        .order("is_read", { ascending: true })
        .order("created_at", { ascending: false })
        .limit(20),
      fetchUnreadUrgentNotificationCount(supabase),
      fetchUnreadTaskCompletionCount(supabase),
      overdueQuery,
      pendingApprovalsPromise,
      profile.role === "owner"
        ? fetchOwnerOperationalAttentionCounts(supabase, { userId: profile.id })
        : Promise.resolve({
            overdueTasks: 0,
            reportBlockers: 0,
            offlineAgents: 0,
            recentErrors24h: 0,
          }),
    ]);

  // Kegagalan query persetujuan ditangani secara tahan gagal (graceful degradation):
  // kembalikan daftar kosong + count 0 agar halaman notifikasi dan data urgen tetap tampil.
  const errorMessage =
    notifRes.error?.message ??
    completionsRes.error?.message ??
    overdueRes.error?.message ??
    null;

  const notifications: UrgentNotificationItem[] = (
    (notifRes.data ?? []) as unknown as RawNotificationRow[]
  ).map(mapNotificationRow);

  const taskCompletions: UrgentNotificationItem[] = (
    (completionsRes.data ?? []) as unknown as RawNotificationRow[]
  ).map(mapNotificationRow);

  const urgentOverdueTasks: UrgentOverdueTaskItem[] = [];
  for (const row of (overdueRes.data ?? []) as unknown as RawOverdueUrgentTaskRow[]) {
    const project = pickSingle(row.project);
    if (
      !row.project_id ||
      !row.due_at ||
      !project ||
      project.archived_at ||
      project.status === "archived"
    ) {
      continue;
    }
    const dueDate = toTaskDueDateString(row.due_at);
    if (dueDate >= todayWita) continue;
    urgentOverdueTasks.push({
      id: row.id,
      project_id: row.project_id,
      project_name: project.name,
      title: row.title,
      status: row.status,
      due_date: dueDate,
      due_at: row.due_at,
      agent: pickSingle(row.agent),
      href: `/projects/${row.project_id}/tasks/${row.id}`,
    });
  }

  const pendingApprovals: PendingApprovalItem[] = approvalsRes.error
    ? []
    : ((approvalsRes.data ?? []) as unknown as RawPendingApprovalRow[]).map(
        (row) => {
          const agent = pickSingle(row.agent);
          const project = pickSingle(row.project);
          const normalizedCategory: ApprovalCategory =
            VALID_APPROVAL_CATEGORIES.has(row.category)
              ? (row.category as ApprovalCategory)
              : "other";
          return {
            id: row.id,
            title: row.title,
            category: row.category,
            category_label: categoryLabel(normalizedCategory),
            created_at: row.created_at,
            agent_name: agent?.name ?? null,
            agent_slug: agent?.slug ?? null,
            project_name: project?.name ?? null,
            href: `/approvals?id=${row.id}`,
          };
        }
      );

  const pendingApprovalsCount = approvalsRes.error
    ? 0
    : typeof approvalsRes.count === "number"
      ? approvalsRes.count
      : pendingApprovals.length;

  const attention = computeAttentionSummary({
    pendingApprovals: pendingApprovalsCount,
    overdueTasks: operationalAttention.overdueTasks,
    reportBlockers: operationalAttention.reportBlockers,
    offlineAgents: operationalAttention.offlineAgents,
    recentErrors24h: operationalAttention.recentErrors24h,
    unreadNotifications: unreadCount,
  });

  const badgeCount = attention.bell_badge_total;

  return {
    data: {
      todayWita,
      notifications,
      taskCompletions,
      unreadCount,
      unreadCompletionsCount: Math.min(unreadCount, unreadCompletionsCount),
      urgentOverdueTasks,
      pendingApprovals,
      pendingApprovalsCount,
      badgeCount,
      attention,
    },
    error: errorMessage,
  };
}
