import type { SupabaseClient } from "@supabase/supabase-js";
import {
  formatActorDisplayName,
  withPlatformColumnFallback,
} from "@/lib/workspace/agent-display-name";
import {
  fetchOwnerAgentTokens,
  isAgentTokenExpired,
  type AgentApiTokenView,
} from "@/lib/agent-api/tokens";
import {
  fetchAgentHealth,
  type AgentHealthItem,
  type AgentHealthReason,
  type AgentDisplayStatus,
  type AgentHealthStatus,
} from "@/lib/workspace/agent-health";
import {
  computeAttentionSummary,
  type UnifiedAttentionSummary,
} from "@/lib/workspace/attention";
import { fetchWorkspaceAvatarMaps } from "@/lib/workspace/avatars-server";
import {
  APPROVAL_AUDIT_LABELS,
  categoryLabel,
  type ApprovalAuditAction,
  type ApprovalCategory,
} from "@/lib/workspace/approvals";
import type { WorkspaceAgent } from "@/lib/workspace/data";
import { fetchUnreadUrgentNotificationCount } from "@/lib/workspace/notifications";
import {
  getTodayWitaDate,
  isUnreadReportBlocker,
} from "@/lib/workspace/reports";
import {
  normalizeBoardStatus,
  type TaskAgentSummary,
} from "@/lib/workspace/tasks";
import type { DashboardTaskStatusCounts } from "@/lib/workspace/progress-waffle";

export type { DashboardTaskStatusCounts };

export interface DashboardAgentStatus {
  agent: WorkspaceAgent;
  activeTasksCount: number;
  inProgressTasksCount: number;
  unreadInboxCount: number;
  hasReportedToday: boolean;
  hasBlockerToday: boolean;
  healthStatus: AgentHealthStatus;
  healthDisplayStatus: AgentDisplayStatus;
  latestSignalAt: string | null;
  latestSignalWita: string | null;
  healthReason: AgentHealthReason;
  currentTaskTitle: string | null;
  lastReportedAt: string | null;
}

export interface DashboardOfflineAgent {
  agentId: string;
  agentSlug: string;
  agentName: string;
  agentPlatform?: string | null;
  brandColor: string;
  latestSignalAt: string | null;
  latestSignalWita: string | null;
  reason: AgentHealthReason;
}

export interface DashboardReportBlocker {
  reportId: string;
  agent: TaskAgentSummary;
  blockersText: string;
  updatedAt: string;
}

export interface DashboardDailyReportItem {
  reportId: string;
  agent: {
    id: string;
    slug: string;
    name: string;
    platform?: string | null;
    division: string;
    brand_color: string;
    avatar_url: string | null;
  };
  oneLineSummary: string;
  hasBlocker: boolean;
  blockersText: string | null;
  updatedAt: string;
}

export interface DashboardDailyReportMissingAgent {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  division: string;
  brand_color: string;
}

export interface DashboardDailyReportsSummary {
  dateWita: string;
  totalActiveAgents: number;
  reportedCount: number;
  missingCount: number;
  blockersCount: number;
  reportedAgents: DashboardDailyReportItem[];
  missingAgents: DashboardDailyReportMissingAgent[];
}

export interface DashboardOverdueTask {
  taskId: string;
  title: string;
  dueAt: string;
  status: string;
  projectId: string;
  projectName: string;
  agent: TaskAgentSummary | null;
}

export interface DashboardPendingApproval {
  id: string;
  title: string;
  category: ApprovalCategory;
  categoryLabel: string;
  description: string | null;
  projectName: string | null;
  createdAt: string;
  agent: TaskAgentSummary | null;
}

export interface DashboardActivityItem {
  id: string;
  source: "project" | "approval";
  actionKind: string;
  count: number;
  actorName: string;
  actorIsOwner: boolean;
  actorAgent: TaskAgentSummary | null;
  contextLabel: string;
  summary: string;
  createdAt: string;
  href: string;
}

export interface DashboardActiveProject {
  id: string;
  code: string;
  name: string;
  status: string;
  lead_agent_slug: string | null;
  lead_agent: TaskAgentSummary | null;
  channel_slug: string | null;
  task_counts: {
    total: number;
    in_progress: number;
    done: number;
  };
  last_activity_at: string;
  next_task_title: string | null;
}

export interface DashboardProgress {
  completedToday: number;
  completedYesterday: number;
  movedToday: number;
  decisionsToday?: number;
  reportsYesterday: number;
  isZeroState: boolean;
  taskStatusCounts?: DashboardTaskStatusCounts;
}

export interface DashboardGettingStarted {
  has_project: boolean;
  has_task: boolean;
  has_active_token: boolean;
  has_connected_agent: boolean;
  all_done: boolean;
}

export type DashboardAttention = UnifiedAttentionSummary;

export interface OwnerDashboardData {
  todayWita: string;
  generatedAt: string;
  agentStatuses: DashboardAgentStatus[];
  offlineAgents: DashboardOfflineAgent[];
  active_projects: DashboardActiveProject[];
  reportBlockers: DashboardReportBlocker[];
  dailyReportsSummary: DashboardDailyReportsSummary;
  overdueTasks: DashboardOverdueTask[];
  pendingApprovalsCount: number;
  pendingApprovals: DashboardPendingApproval[];
  recentActivities: DashboardActivityItem[];
  getting_started: DashboardGettingStarted;
  attention: DashboardAttention;
  progress: DashboardProgress;
}

const AGENT_ORDER: Record<string, number> = {
  elsa: 1,
  sam: 2,
  deva: 3,
  lulu: 4,
};

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function buildOneLineText(
  text: string | null | undefined,
  maxLength = 180
): string {
  const cleaned = (text ?? "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, maxLength - 3).trimEnd()}...`;
}

function toDueDateString(iso: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Makassar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(iso));
    const y = parts.find((p) => p.type === "year")?.value ?? "9999";
    const m = parts.find((p) => p.type === "month")?.value ?? "12";
    const d = parts.find((p) => p.type === "day")?.value ?? "31";
    return `${y}-${m}-${d}`;
  } catch {
    return "9999-12-31";
  }
}

function maxIsoTimestamp(candidates: Array<string | null | undefined>): string {
  let latestMs = 0;
  let latestIso = new Date(0).toISOString();
  for (const iso of candidates) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms) && ms >= latestMs) {
      latestMs = ms;
      latestIso = iso;
    }
  }
  return latestIso;
}

/**
 * Menghitung progres empat langkah awal untuk kartu panduan "Mulai di MuseOS"
 * sekaligus jumlah agent berstatus Offline dari satu panggilan fetchAgentHealth
 * agar tidak memanggil query kesehatan agent dua kali.
 * Kegagalan query pada langkah tertentu tidak pernah menggagalkan seluruh dashboard.
 */
async function fetchGettingStartedAndHealth(
  supabase: SupabaseClient,
  now: Date
): Promise<{
  getting_started: DashboardGettingStarted;
  offline_agents: number;
  healthItems: AgentHealthItem[];
}> {
  const [has_project, has_task, tokenAndAgent] = await Promise.all([
    (async () => {
      try {
        const res = await supabase
          .from("projects")
          .select("id")
          .neq("status", "archived")
          .is("archived_at", null)
          .limit(1);
        if (res.error) return false;
        return (res.data ?? []).length > 0;
      } catch {
        return false;
      }
    })(),
    (async () => {
      try {
        const res = await supabase
          .from("tasks")
          .select(
            "id, project:projects!tasks_project_id_fkey(status, archived_at)"
          )
          .not("project_id", "is", null)
          .is("archived_at", null)
          .limit(20);
        if (res.error) return false;
        type RawStarterTask = {
          id: string;
          project?:
            | { status?: string | null; archived_at?: string | null }
            | Array<{ status?: string | null; archived_at?: string | null }>
            | null;
        };
        return ((res.data ?? []) as unknown as RawStarterTask[]).some((row) => {
          const proj = pickSingle(row.project);
          return proj !== null && proj.status !== "archived" && !proj.archived_at;
        });
      } catch {
        return false;
      }
    })(),
    (async () => {
      let has_active_token = false;
      let tokensForHealth: AgentApiTokenView[] = [];
      try {
        const tokensRes = await fetchOwnerAgentTokens(supabase);
        if (!tokensRes.error) {
          tokensForHealth = tokensRes.tokens;
          has_active_token = tokensRes.tokens.some(
            (t) =>
              t.is_active &&
              !t.revoked_at &&
              !isAgentTokenExpired(t.expires_at, now)
          );
        }
      } catch {
        has_active_token = false;
        tokensForHealth = [];
      }

      let has_connected_agent = false;
      let offline_agents = 0;
      let healthItems: AgentHealthItem[] = [];
      try {
        const healthRes = await fetchAgentHealth(supabase, {
          tokens: tokensForHealth,
          now,
        });
        healthItems = healthRes.items;
        has_connected_agent = healthRes.items.some((item) =>
          Boolean(
            item.latestSignalAt ||
              item.tokenLastUsedAt ||
              item.operatorLastSeenAt ||
              item.lastActivityAt
          )
        );
        offline_agents = healthRes.items.filter(
          (item) => item.status === "offline"
        ).length;
      } catch {
        has_connected_agent = false;
        offline_agents = 0;
        healthItems = [];
      }

      return { has_active_token, has_connected_agent, offline_agents, healthItems };
    })(),
  ]);

  const has_active_token = tokenAndAgent.has_active_token;
  const has_connected_agent = tokenAndAgent.has_connected_agent;
  const all_done =
    has_project && has_task && has_active_token && has_connected_agent;

  return {
    getting_started: {
      has_project,
      has_task,
      has_active_token,
      has_connected_agent,
      all_done,
    },
    offline_agents: tokenAndAgent.offline_agents,
    healthItems: tokenAndAgent.healthItems,
  };
}

/**
 * Menghitung jumlah catatan error server (app_error_logs) dalam 24 jam terakhir
 * menggunakan klien sesi Owner (RLS SELECT khusus Owner sejak Task 36).
 * Bila query gagal, mengembalikan 0 tanpa menggagalkan payload dashboard.
 */
async function fetchRecentErrorsCount24h(
  supabase: SupabaseClient,
  now: Date
): Promise<number> {
  try {
    const sinceIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const res = await supabase
      .from("app_error_logs")
      .select("id", { count: "exact", head: true })
      .gte("created_at", sinceIso);
    if (res.error) return 0;
    return res.count ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Memuat seluruh ringkasan Dashboard Owner dari tabel yang sudah ada di bawah RLS pengguna aktif.
 * Tidak memakai service_role.
 */
export async function fetchOwnerDashboardData(
  supabase: SupabaseClient
): Promise<OwnerDashboardData> {
  const todayWita = getTodayWitaDate();
  const now = new Date();
  const yesterdayWita = (() => {
    const d = new Date(`${todayWita}T12:00:00+08:00`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  })();

  const [
    agentsRes,
    tasksRes,
    inboxUnreadRes,
    reportsTodayRes,
    pendingApprovalsRes,
    projectActivitiesRes,
    approvalAuditRes,
    activeProjectsRes,
    allProjectTasksRes,
    projectChannelsRes,
    latestProjectActivitiesRes,
    gettingStartedAndHealth,
    recentErrors24h,
    unreadNotificationsCount,
    avatarMaps,
  ] = await Promise.all([
    withPlatformColumnFallback(
      () =>
        supabase
          .from("agents")
          .select("id, slug, name, platform, division, description, brand_color, is_orchestrator")
          .eq("is_active", true),
      () =>
        supabase
          .from("agents")
          .select("id, slug, name, division, description, brand_color, is_orchestrator")
          .eq("is_active", true)
    ),
    supabase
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
      .not("project_id", "is", null)
      .is("archived_at", null)
      .neq("status", "done"),
    supabase
      .from("agent_inbox_items")
      .select(
        "id, agent_id, source_type, project:projects!agent_inbox_items_project_id_fkey(status, archived_at), task:tasks!agent_inbox_items_task_id_fkey(archived_at)"
      )
      .eq("status", "unread"),
    supabase
      .from("daily_reports")
      .select(
        `
        id,
        agent_id,
        report_date,
        summary,
        completed_today,
        in_progress,
        blockers_text,
        plan_tomorrow,
        submitted_at,
        owner_read_at,
        updated_at,
        agent:agents!daily_reports_agent_id_fkey(id, slug, name, brand_color)
      `
      )
      .in("report_date", [todayWita, yesterdayWita])
      .limit(400),
    // Tanpa filter kategori: menghitung dan mengambil semua approval berstatus 'pending' dari seluruh kategori.
    supabase
      .from("approvals")
      .select(
        `
        id,
        title,
        category,
        description,
        created_at,
        agent:agents!approvals_agent_id_fkey(id, slug, name, brand_color),
        project:projects!approvals_project_id_fkey(id, name)
      `,
        { count: "exact" }
      )
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("project_activities")
      .select(
        `
        id,
        project_id,
        event_type,
        summary,
        created_at,
        project:projects!project_activities_project_id_fkey(id, name),
        actor_user:users!project_activities_actor_user_id_fkey(id, full_name, role),
        actor_agent:agents!project_activities_actor_agent_id_fkey(id, slug, name, brand_color)
      `
      )
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("approval_audit_logs")
      .select(
        `
        id,
        approval_id,
        action,
        note,
        created_at,
        approval:approvals!approval_audit_logs_approval_id_fkey(id, title),
        agent:agents!approval_audit_logs_agent_id_fkey(id, slug, name, brand_color),
        actor_user:users!approval_audit_logs_actor_user_id_fkey(id, full_name, role)
      `
      )
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("projects")
      .select(
        `
        id,
        code,
        name,
        status,
        lead_agent_id,
        created_at,
        updated_at,
        lead_agent:agents!projects_lead_agent_id_fkey(id, slug, name, brand_color)
      `
      )
      .eq("status", "active")
      .is("archived_at", null),
    supabase
      .from("tasks")
      .select("id, project_id, status, updated_at")
      .not("project_id", "is", null)
      .is("archived_at", null),
    supabase
      .from("channels")
      .select("project_id, slug")
      .eq("kind", "project")
      .not("project_id", "is", null),
    supabase
      .from("project_activities")
      .select("project_id, created_at, event_type")
      .order("created_at", { ascending: false })
      .limit(500),
    fetchGettingStartedAndHealth(supabase, now),
    fetchRecentErrorsCount24h(supabase, now),
    fetchUnreadUrgentNotificationCount(supabase),
    fetchWorkspaceAvatarMaps(supabase),
  ]);

  const { getting_started, offline_agents, healthItems } = gettingStartedAndHealth;
  const healthByAgentId = new Map(
    healthItems.map((item) => [item.agent.id, item])
  );

  const agents = ((agentsRes.data ?? []) as WorkspaceAgent[])
    .map((agent) => ({
      ...agent,
      avatar_url: avatarMaps.byAgentId[agent.id] ?? null,
    }))
    .sort((a, b) => {
      const ra = AGENT_ORDER[a.slug] ?? 99;
      const rb = AGENT_ORDER[b.slug] ?? 99;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name);
    });

  type RawTask = {
    id: string;
    project_id: string | null;
    agent_id: string;
    title: string;
    status: string;
    due_at: string | null;
    project:
      | { id: string; name: string; status: string; archived_at?: string | null }
      | Array<{
          id: string;
          name: string;
          status: string;
          archived_at?: string | null;
        }>
      | null;
    agent: TaskAgentSummary | TaskAgentSummary[] | null;
  };

  const activeTasks = ((tasksRes.data ?? []) as unknown as RawTask[]).filter(
    (t) => {
      const proj = pickSingle(t.project);
      return proj !== null && proj.status !== "archived" && !proj.archived_at;
    }
  );

  type RawUnreadInbox = {
    id: string;
    agent_id: string;
    source_type?: string | null;
    project?:
      | { status?: string | null; archived_at?: string | null }
      | Array<{ status?: string | null; archived_at?: string | null }>
      | null;
    task?:
      | { archived_at?: string | null }
      | Array<{ archived_at?: string | null }>
      | null;
  };
  const unreadItems = (
    (inboxUnreadRes.data ?? []) as unknown as RawUnreadInbox[]
  ).filter((item) => {
    if (item.source_type === "approval_decision") return true;
    const linkedTask = pickSingle(item.task);
    if (linkedTask?.archived_at) return false;
    const linkedProj = pickSingle(item.project);
    if (linkedProj && (linkedProj.archived_at || linkedProj.status === "archived")) {
      return false;
    }
    return true;
  });

  type RawReport = {
    id: string;
    agent_id: string;
    report_date: string;
    summary: string | null;
    completed_today: string | null;
    in_progress: string | null;
    blockers_text: string | null;
    plan_tomorrow: string | null;
    submitted_at: string | null;
    owner_read_at?: string | null;
    updated_at: string;
    agent: TaskAgentSummary | TaskAgentSummary[] | null;
  };
  const allReports = (reportsTodayRes.data ?? []) as unknown as RawReport[];
  const reportsToday = allReports.filter((r) => r.report_date === todayWita);
  const reportsYesterday = allReports.filter(
    (r) => r.report_date === yesterdayWita
  ).length;
  const reportByAgent = new Map(reportsToday.map((r) => [r.agent_id, r]));

  const reportedAgents: DashboardDailyReportItem[] = [];
  const missingAgents: DashboardDailyReportMissingAgent[] = [];
  for (const agent of agents) {
    const todayRep = reportByAgent.get(agent.id) ?? null;
    if (!todayRep) {
      missingAgents.push({
        id: agent.id,
        slug: agent.slug,
        name: agent.name,
        division: agent.division,
        brand_color: agent.brand_color,
      });
      continue;
    }

    const oneLineSummary =
      buildOneLineText(todayRep.completed_today, 180) ||
      buildOneLineText(todayRep.summary, 180) ||
      buildOneLineText(todayRep.in_progress, 180) ||
      buildOneLineText(todayRep.plan_tomorrow, 180) ||
      buildOneLineText(todayRep.blockers_text, 180) ||
      "Laporan harian tercatat.";
    const blockerLine = buildOneLineText(todayRep.blockers_text, 160);

    reportedAgents.push({
      reportId: todayRep.id,
      agent: {
        id: agent.id,
        slug: agent.slug,
        name: agent.name,
        division: agent.division,
        brand_color: agent.brand_color,
        avatar_url: agent.avatar_url ?? null,
      },
      oneLineSummary,
      hasBlocker: blockerLine !== "",
      blockersText: blockerLine || null,
      updatedAt: todayRep.updated_at || todayRep.submitted_at || now.toISOString(),
    });
  }

  const dailyReportsSummary: DashboardDailyReportsSummary = {
    dateWita: todayWita,
    totalActiveAgents: agents.length,
    reportedCount: reportedAgents.length,
    missingCount: missingAgents.length,
    blockersCount: reportedAgents.filter((item) => item.hasBlocker).length,
    reportedAgents,
    missingAgents,
  };

  // Bagian 1: Status Agent (termasuk status online/offline + sinyal terakhir)
  const agentStatuses: DashboardAgentStatus[] = agents.map((agent) => {
    const agentTasks = activeTasks.filter((t) => t.agent_id === agent.id);
    const inProgressTasksCount = agentTasks.filter(
      (t) => t.status === "in_progress"
    ).length;
    const unreadInboxCount = unreadItems.filter(
      (i) => i.agent_id === agent.id
    ).length;
    const todayRep = reportByAgent.get(agent.id) ?? null;
    const health = healthByAgentId.get(agent.id) ?? null;

    return {
      agent,
      activeTasksCount: agentTasks.length,
      inProgressTasksCount,
      unreadInboxCount,
      hasReportedToday: Boolean(todayRep),
      hasBlockerToday: Boolean(todayRep && (todayRep.blockers_text ?? "").trim() !== ""),
      healthStatus: health?.status ?? "offline",
      healthDisplayStatus: health?.displayStatus ?? "disconnected",
      latestSignalAt: health?.latestSignalAt ?? null,
      latestSignalWita: health?.latestSignalWita ?? null,
      healthReason: health?.reason ?? null,
      currentTaskTitle:
        agentTasks.find((t) => t.status === "in_progress")?.title ??
        agentTasks.find((t) => t.status === "in_review")?.title ??
        null,
      lastReportedAt: todayRep
        ? todayRep.updated_at || todayRep.submitted_at || null
        : null,
    };
  });

  const offlineAgents: DashboardOfflineAgent[] = agentStatuses
    .filter((item) => item.healthStatus === "offline")
    .map((item) => ({
      agentId: item.agent.id,
      agentSlug: item.agent.slug,
      agentName: item.agent.name,
      agentPlatform: item.agent.platform ?? null,
      brandColor: item.agent.brand_color,
      latestSignalAt: item.latestSignalAt,
      latestSignalWita: item.latestSignalWita,
      reason: item.healthReason,
    }));

  // Bagian 2a: Hambatan dari laporan harian hari ini (WITA) yang belum dibaca Owner
  const reportBlockers: DashboardReportBlocker[] = reportsToday
    .filter(isUnreadReportBlocker)
    .map((r) => {
      const agent = pickSingle(r.agent);
      return {
        reportId: r.id,
        agent: agent ?? {
          id: r.agent_id,
          slug: "agent",
          name: "Agent",
          brand_color: "#475569",
        },
        blockersText: (r.blockers_text ?? "").trim(),
        updatedAt: r.updated_at,
      };
    });

  // Bagian 2b: Tugas lewat tenggat (tanggal tenggat < todayWita dan belum Selesai)
  const overdueTasks: DashboardOverdueTask[] = activeTasks
    .filter((t) => {
      if (!t.due_at || !t.project_id) return false;
      return toDueDateString(t.due_at) < todayWita;
    })
    .sort((a, b) => (a.due_at ?? "").localeCompare(b.due_at ?? ""))
    .map((t) => {
      const proj = pickSingle(t.project);
      return {
        taskId: t.id,
        title: t.title,
        dueAt: t.due_at!,
        status: t.status,
        projectId: t.project_id!,
        projectName: proj?.name ?? "Proyek",
        agent: pickSingle(t.agent),
      };
    });

  // Bagian 3: Menunggu Persetujuan (semua kategori, tanpa filter kategori)
  type RawApproval = {
    id: string;
    title: string;
    category: string;
    description: string | null;
    created_at: string;
    agent: TaskAgentSummary | TaskAgentSummary[] | null;
    project: { id: string; name: string } | Array<{ id: string; name: string }> | null;
  };
  const pendingRows = (pendingApprovalsRes.data ?? []) as unknown as RawApproval[];
  const pendingApprovals: DashboardPendingApproval[] = pendingRows.map((a) => {
    const cat = (a.category || "other") as ApprovalCategory;
    const proj = pickSingle(a.project);
    return {
      id: a.id,
      title: a.title,
      category: cat,
      categoryLabel: categoryLabel(cat),
      description: a.description ?? null,
      projectName: proj?.name ?? null,
      createdAt: a.created_at,
      agent: pickSingle(a.agent),
    };
  });

  // Bagian 4: Aktivitas Terbaru (gabungan project_activities + approval_audit_logs,
  // tergrup per aktor + jenis aksi, maks 5 baris)
  type RawProjActivity = {
    id: string;
    project_id: string;
    event_type: string;
    summary: string;
    created_at: string;
    project: { id: string; name: string } | Array<{ id: string; name: string }> | null;
    actor_user:
      | { id: string; full_name: string; role: string }
      | Array<{ id: string; full_name: string; role: string }>
      | null;
    actor_agent: TaskAgentSummary | TaskAgentSummary[] | null;
  };

  function classifyProjectActivityKind(eventType: string, summary: string): string {
    if (eventType === "task_moved" || eventType === "task_status_changed") {
      const lower = summary.toLowerCase();
      if (
        lower.includes("ke selesai") ||
        lower.includes('ke "selesai"') ||
        lower.includes("menjadi selesai") ||
        lower.includes("menyelesaikan") ||
        lower.includes("status selesai")
      ) {
        return "task_completed";
      }
      return "task_status_changed";
    }
    return eventType || "project_activity";
  }

  function formatGroupedSummary(
    actionKind: string,
    count: number,
    projectName: string | null,
    singleSummary: string
  ): string {
    if (count <= 1) return singleSummary;
    const projectSuffix = projectName ? ` di ${projectName}` : "";
    switch (actionKind) {
      case "task_completed":
        return `Menyelesaikan ${count} tugas${projectSuffix}.`;
      case "task_status_changed":
        return `Mengubah status ${count} tugas${projectSuffix}.`;
      case "task_created":
        return `Membuat ${count} tugas baru${projectSuffix}.`;
      case "task_updated":
        return `Memperbarui ${count} tugas${projectSuffix}.`;
      case "task_deleted":
        return `Menghapus ${count} tugas${projectSuffix}.`;
      case "task_archived":
        return `Mengarsipkan ${count} tugas${projectSuffix}.`;
      case "project_archived":
        return `Mengarsipkan ${count} papan proyek.`;
      case "task_comment_added":
        return `Menambahkan ${count} komentar tugas${projectSuffix}.`;
      case "task_attachment_added":
        return `Mengunggah ${count} lampiran tugas${projectSuffix}.`;
      case "handoff_created":
        return `Mengirim ${count} serah terima tugas${projectSuffix}.`;
      case "handoff_accepted":
        return `Menerima ${count} serah terima tugas${projectSuffix}.`;
      case "approval:submitted":
        return `Mengajukan ${count} permintaan persetujuan.`;
      case "approval:approved":
        return `Menyetujui ${count} permintaan persetujuan.`;
      case "approval:rejected":
        return `Menolak ${count} permintaan persetujuan.`;
      case "approval:revision_requested":
        return `Meminta revisi pada ${count} permintaan persetujuan.`;
      case "approval:resubmitted":
        return `Mengajukan ulang ${count} permintaan persetujuan.`;
      default:
        return `Melakukan ${count} aktivitas${projectSuffix}.`;
    }
  }

  interface RawMergedActivity extends DashboardActivityItem {
    groupKey: string;
    projectName: string | null;
  }

  const projectFeed: RawMergedActivity[] = (
    (projectActivitiesRes.data ?? []) as unknown as RawProjActivity[]
  ).map((act) => {
    const proj = pickSingle(act.project);
    const actorUser = pickSingle(act.actor_user);
    const actorAgent = pickSingle(act.actor_agent);
    const actorName = formatActorDisplayName({
      agent: actorAgent,
      user: actorUser,
      fallback: "Sistem",
    });
    const actorKey = actorAgent?.id ?? actorUser?.id ?? actorName;
    const actionKind = classifyProjectActivityKind(act.event_type, act.summary);
    return {
      id: `project-${act.id}`,
      source: "project",
      actionKind,
      count: 1,
      actorName,
      actorIsOwner: actorUser?.role === "owner",
      actorAgent,
      contextLabel: proj ? proj.name : "Proyek",
      summary: act.summary,
      createdAt: act.created_at,
      href: `/projects/${act.project_id}/timeline`,
      groupKey: `project|${actorKey}|${actionKind}|${act.project_id}`,
      projectName: proj?.name ?? null,
    };
  });

  type RawApprovalAudit = {
    id: string;
    approval_id: string;
    action: string;
    note: string | null;
    created_at: string;
    approval: { id: string; title: string } | Array<{ id: string; title: string }> | null;
    agent: TaskAgentSummary | TaskAgentSummary[] | null;
    actor_user:
      | { id: string; full_name: string; role: string }
      | Array<{ id: string; full_name: string; role: string }>
      | null;
  };
  const approvalFeed: RawMergedActivity[] = (
    (approvalAuditRes.data ?? []) as unknown as RawApprovalAudit[]
  ).map((log) => {
    const approval = pickSingle(log.approval);
    const actorUser = pickSingle(log.actor_user);
    const agent = pickSingle(log.agent);
    const actionLabel =
      APPROVAL_AUDIT_LABELS[log.action as ApprovalAuditAction] ?? log.action;
    const titlePart = approval?.title ? `"${approval.title}"` : "pengajuan";
    const notePart = log.note ? ` Catatan: "${log.note}"` : "";
    const actorName = formatActorDisplayName({
      agent: actorUser?.role === "owner" ? null : agent,
      user: actorUser,
      fallback: "Pengguna",
    });
    const actorKey = actorUser?.id ?? agent?.id ?? actorName;
    const actionKind = `approval:${log.action}`;

    return {
      id: `approval-${log.id}`,
      source: "approval",
      actionKind,
      count: 1,
      actorName,
      actorIsOwner: actorUser?.role === "owner",
      actorAgent: actorUser?.role === "owner" ? null : agent,
      contextLabel: "Persetujuan",
      summary: `${actionLabel} ${titlePart}.${notePart}`,
      createdAt: log.created_at,
      href: "/approvals",
      groupKey: `approval|${actorKey}|${actionKind}`,
      projectName: null,
    };
  });

  const mergedSorted = [...projectFeed, ...approvalFeed].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  // Kelompokkan per aktor + jenis aksi (tetap mempertahankan urutan terbaru)
  const groupedMap = new Map<string, RawMergedActivity>();
  for (const item of mergedSorted) {
    const existing = groupedMap.get(item.groupKey);
    if (!existing) {
      groupedMap.set(item.groupKey, { ...item });
    } else {
      existing.count += 1;
      existing.summary = formatGroupedSummary(
        existing.actionKind,
        existing.count,
        existing.projectName,
        existing.summary
      );
    }
  }

  const recentActivities: DashboardActivityItem[] = Array.from(groupedMap.values())
    .slice(0, 5)
    .map(({ groupKey: _g, projectName: _p, ...rest }) => {
      void _g;
      void _p;
      return rest;
    });

  // Bagian Proyek Aktif (daftar proyek berstatus active beserta pimpinan dan hitungan tugas)
  type RawActiveProject = {
    id: string;
    code: string;
    name: string;
    status: string;
    lead_agent_id: string | null;
    created_at: string;
    updated_at: string;
    lead_agent: TaskAgentSummary | TaskAgentSummary[] | null;
  };

  const projectChannelSlugById = new Map<string, string>();
  for (const ch of (projectChannelsRes.data ?? []) as Array<{
    project_id: string | null;
    slug: string;
  }>) {
    if (ch.project_id && !projectChannelSlugById.has(ch.project_id)) {
      projectChannelSlugById.set(ch.project_id, ch.slug);
    }
  }

  const projectTaskStats = new Map<
    string,
    { total: number; in_progress: number; done: number; latestTaskUpdatedAt: string | null }
  >();
  for (const t of (allProjectTasksRes.data ?? []) as Array<{
    id: string;
    project_id: string | null;
    status: string;
    updated_at: string;
  }>) {
    if (!t.project_id || t.status === "cancelled") continue;
    const entry = projectTaskStats.get(t.project_id) ?? {
      total: 0,
      in_progress: 0,
      done: 0,
      latestTaskUpdatedAt: null,
    };
    entry.total += 1;
    if (t.status === "done") {
      entry.done += 1;
    } else if (t.status === "in_progress" || t.status === "in_review") {
      entry.in_progress += 1;
    }
    if (
      !entry.latestTaskUpdatedAt ||
      Date.parse(t.updated_at) > Date.parse(entry.latestTaskUpdatedAt)
    ) {
      entry.latestTaskUpdatedAt = t.updated_at;
    }
    projectTaskStats.set(t.project_id, entry);
  }

  const latestActivityByProject = new Map<string, string>();
  for (const act of (latestProjectActivitiesRes.data ?? []) as Array<{
    project_id: string;
    created_at: string;
  }>) {
    if (!latestActivityByProject.has(act.project_id)) {
      latestActivityByProject.set(act.project_id, act.created_at);
    }
  }

  const active_projects: DashboardActiveProject[] = (
    (activeProjectsRes.data ?? []) as unknown as RawActiveProject[]
  )
    .map((proj) => {
      const leadAgent = pickSingle(proj.lead_agent);
      const stats = projectTaskStats.get(proj.id);
      const lastActivityAt = maxIsoTimestamp([
        proj.created_at,
        proj.updated_at,
        stats?.latestTaskUpdatedAt,
        latestActivityByProject.get(proj.id),
      ]);
      return {
        id: proj.id,
        code: proj.code,
        name: proj.name,
        status: proj.status,
        lead_agent_slug: leadAgent?.slug ?? null,
        lead_agent: leadAgent,
        channel_slug: projectChannelSlugById.get(proj.id) ?? null,
        task_counts: {
          total: stats?.total ?? 0,
          in_progress: stats?.in_progress ?? 0,
          done: stats?.done ?? 0,
        },
        last_activity_at: lastActivityAt,
        next_task_title:
          activeTasks.find(
            (t) => t.project_id === proj.id && t.status === "in_progress"
          )?.title ??
          activeTasks.find(
            (t) => t.project_id === proj.id && t.status === "in_review"
          )?.title ??
          null,
      };
    })
    .sort(
      (a, b) =>
        Date.parse(b.last_activity_at) - Date.parse(a.last_activity_at)
    );

  const pendingApprovalsCount =
    typeof pendingApprovalsRes.count === "number"
      ? pendingApprovalsRes.count
      : pendingApprovals.length;

  // Definisi tunggal angka perhatian (src/lib/workspace/attention.ts):
  // badge lonceng = Perlu Keputusanmu + Butuh Perhatian.
  const attention: DashboardAttention = computeAttentionSummary({
    pendingApprovals: pendingApprovalsCount,
    overdueTasks: overdueTasks.length,
    reportBlockers: reportBlockers.length,
    offlineAgents: offline_agents,
    recentErrors24h,
    unreadNotifications: unreadNotificationsCount,
  });

  const witaDateOf = (iso: string) => toDueDateString(iso);
  let completedToday = 0;
  let completedYesterday = 0;
  const nonArchivedProjectIds = new Set<string>(
    active_projects.map((proj) => proj.id)
  );
  for (const t of activeTasks) {
    if (t.project_id) nonArchivedProjectIds.add(t.project_id);
  }

  let waffleDone = 0;
  for (const t of (allProjectTasksRes.data ?? []) as Array<{
    project_id: string | null;
    status: string;
    updated_at: string;
  }>) {
    if (t.status !== "done") continue;
    if (t.project_id && nonArchivedProjectIds.has(t.project_id)) {
      waffleDone += 1;
    }
    const d = witaDateOf(t.updated_at);
    if (d === todayWita) completedToday += 1;
    else if (d === yesterdayWita) completedYesterday += 1;
  }

  let waffleInProgress = 0;
  let waffleInReview = 0;
  let waffleTodo = 0;
  let waffleOverdue = 0;
  for (const t of activeTasks) {
    if (t.status === "cancelled") continue;
    if (t.due_at && t.project_id && toDueDateString(t.due_at) < todayWita) {
      waffleOverdue += 1;
      continue;
    }
    const normalized = normalizeBoardStatus(t.status);
    if (normalized === "in_progress") waffleInProgress += 1;
    else if (normalized === "in_review") waffleInReview += 1;
    else waffleTodo += 1;
  }

  const taskStatusCounts: DashboardTaskStatusCounts = {
    done: waffleDone,
    in_progress: waffleInProgress,
    in_review: waffleInReview,
    todo: waffleTodo,
    overdue: waffleOverdue,
    total:
      waffleDone +
      waffleInProgress +
      waffleInReview +
      waffleTodo +
      waffleOverdue,
  };

  const movedToday = (
    (latestProjectActivitiesRes.data ?? []) as Array<{
      created_at: string;
      event_type?: string;
    }>
  ).filter(
    (a) =>
      (a.event_type === "task_moved" ||
        a.event_type === "task_status_changed") &&
      witaDateOf(a.created_at) === todayWita
  ).length;

  const decisionsToday = (
    (approvalAuditRes.data ?? []) as unknown as RawApprovalAudit[]
  ).filter(
    (log) =>
      (log.action === "approved" ||
        log.action === "rejected" ||
        log.action === "revision_requested") &&
      witaDateOf(log.created_at) === todayWita
  ).length;

  return {
    todayWita,
    generatedAt: now.toISOString(),
    agentStatuses,
    offlineAgents,
    active_projects,
    reportBlockers,
    dailyReportsSummary,
    overdueTasks,
    pendingApprovalsCount,
    pendingApprovals: pendingApprovals.slice(0, 8),
    recentActivities,
    getting_started,
    attention,
    progress: {
      completedToday,
      completedYesterday,
      movedToday,
      decisionsToday,
      reportsYesterday,
      isZeroState: !getting_started.has_project && !getting_started.has_task,
      taskStatusCounts,
    },
  };
}
