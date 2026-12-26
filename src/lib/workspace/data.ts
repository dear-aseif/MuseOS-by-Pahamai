import { cache } from "react";
import {
  fetchOwnerAgentTokenSignals,
  type AgentTokenSignal,
} from "@/lib/agent-api/tokens";
import { getCurrentProfile, type CurrentProfile } from "@/lib/auth/profile";
import {
  APPROVAL_STATUS_LABELS,
  fetchPendingApprovalsCount,
  type ApprovalStatus,
} from "@/lib/workspace/approvals";
import {
  fetchOverdueProjectTasksCount,
  fetchRecentErrors24hCount,
} from "@/lib/workspace/attention";
import {
  fetchWorkspaceActiveUsers,
  type WorkspaceActiveUser,
  type WorkspaceAvatarMaps,
} from "@/lib/workspace/avatars-server";
import {
  fetchAccessibleChannelActivities,
  type ChannelAgentActivity,
} from "@/lib/workspace/channel-activity";
import type { InboxSourceType } from "@/lib/workspace/inbox";
import { fetchChannelUnreadCounts } from "@/lib/workspace/channel-unread";
import {
  fetchBellBadgeCount,
  fetchUnreadUrgentNotificationCount,
} from "@/lib/workspace/notifications";
import {
  buildTeamPresenceItems,
  type AgentPresenceItem,
  type RawPresenceRow,
} from "@/lib/workspace/presence";
import {
  formatAgentDisplayName,
  formatAgentDmLabel,
  withPlatformColumnFallback,
} from "@/lib/workspace/agent-display-name";
import {
  DAILY_REPORT_SHELL_SELECT,
  getTodayWitaDate,
} from "@/lib/workspace/reports";
import { compareSortOrder } from "@/lib/workspace/sidebar-order";

export interface WorkspaceAgent {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  division: string;
  description: string;
  brand_color: string;
  is_orchestrator: boolean;
  avatar_url?: string | null;
}

export interface WorkspaceChannel {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: "general" | "division" | "project" | "dm";
  agent_id: string | null;
  project_id: string | null;
  project_archived?: boolean;
  owner_only_write?: boolean;
  sort_order?: number | null;
  agent: WorkspaceAgent | null;
}

export interface WorkspaceDmTarget {
  target_key: string;
  display_name: string;
  platform?: string | null;
  subtitle: string;
  brand_color: string;
  is_owner: boolean;
  is_orchestrator: boolean;
  dm_slug: string;
  avatar_url?: string | null;
}

export interface WorkspaceAgentDmItem {
  id: string;
  slug: string;
  name: string;
  label: string;
  participants: WorkspaceAgent[];
}

export interface ShellUnreadInboxItem {
  id: string;
  agent_id: string;
  agent_slug: string | null;
  agent_name: string | null;
  source_type: InboxSourceType;
  task_title: string;
  project_name: string;
  created_at: string;
}

export interface ShellRecentReportItem {
  id: string;
  report_date: string;
  agent_id: string;
  agent_slug: string | null;
  agent_name: string;
  brand_color: string | null;
}

export interface ShellRoutineItem {
  id: string;
  title: string;
  is_active: boolean;
  sort_order?: number | null;
}

export interface WorkspaceShellData {
  profile: CurrentProfile | null;
  channels: WorkspaceChannel[];
  agents: WorkspaceAgent[];
  dmTargets: WorkspaceDmTarget[];
  agentDmChannels: WorkspaceAgentDmItem[];
  inboxUnreadCount: number;
  initialUnreadInboxItems: ShellUnreadInboxItem[];
  channelMemberAgentIds: Record<string, string[]>;
  channelMemberRoles: Record<string, Record<string, string>>;
  recentReports: ShellRecentReportItem[];
  routines: ShellRoutineItem[];
  channelUnread: Record<string, number>;
  pendingApprovalsCount: number;
  urgentUnreadCount: number;
  agentPresence: AgentPresenceItem[];
  channelActivities: Record<string, ChannelAgentActivity[]>;
}

interface RawChannelRow {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: "general" | "division" | "project" | "dm";
  agent_id: string | null;
  project_id: string | null;
  owner_only_write?: boolean | null;
  sort_order?: number | null;
  project?:
    | { status?: string | null; archived_at?: string | null }
    | Array<{ status?: string | null; archived_at?: string | null }>
    | null;
}

interface RawShellInboxRow {
  id: string;
  agent_id: string;
  source_type: string;
  source_id: string;
  metadata?: Record<string, unknown> | null;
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
  task:
    | { id: string; title: string; archived_at?: string | null }
    | Array<{ id: string; title: string; archived_at?: string | null }>
    | null;
}

interface RawShellDailyReportRow {
  id: string;
  agent_id: string;
  report_date: string;
  blockers_text: string | null;
  owner_read_at?: string | null;
  agent:
    | { id: string; slug: string; name: string; brand_color: string }
    | Array<{ id: string; slug: string; name: string; brand_color: string }>
    | null;
}

export interface WorkspaceShellContext {
  shell: WorkspaceShellData;
  avatarMaps: WorkspaceAvatarMaps;
  ownerTokenSignals: AgentTokenSignal[];
  channelActivitiesTruncated: boolean;
  dmChannels: RawChannelRow[];
}

const CHANNELS_LIMIT = 500;
const AGENTS_LIMIT = 200;
const PRESENCE_LIMIT = 200;
const CHANNEL_MEMBERS_LIMIT = 2000;

const AGENT_ORDER: Record<string, number> = {
  elsa: 1,
  sam: 2,
  deva: 3,
  lulu: 4,
};

const GENERAL_CHANNEL_ORDER: Record<string, number> = {
  umum: 1,
  pengumuman: 2,
};

const EMPTY_AVATAR_MAPS: WorkspaceAvatarMaps = {
  byUserId: {},
  byAgentId: {},
  byAgentSlug: {},
  ownerAvatarUrl: null,
};

const EMPTY_SHELL_DATA: WorkspaceShellData = {
  profile: null,
  channels: [],
  agents: [],
  dmTargets: [],
  agentDmChannels: [],
  inboxUnreadCount: 0,
  initialUnreadInboxItems: [],
  channelMemberAgentIds: {},
  channelMemberRoles: {},
  recentReports: [],
  routines: [],
  channelUnread: {},
  pendingApprovalsCount: 0,
  urgentUnreadCount: 0,
  agentPresence: [],
  channelActivities: {},
};

/**
 * Identitas pasangan DM berbasis user id terurut (T-04). Slug legacy
 * dm-<key_a>-<key_b> ambigu karena slug agent boleh mengandung '-':
 * pasangan (a-b, c) dan (a, b-c) menghasilkan slug yang sama. Channel baru
 * memakai slug dm-<uuid_kecil>-<uuid_besar>; channel lama yang anggotanya
 * tepat pasangan ini tetap ditunjuk lewat slug aslinya.
 */
function dmPairKey(aUserId: string, bUserId: string): string {
  const [first, second] = [aUserId.toLowerCase(), bUserId.toLowerCase()].sort();
  return `${first}:${second}`;
}

function canonicalDmSlug(aUserId: string, bUserId: string): string {
  const [first, second] = [aUserId.toLowerCase(), bUserId.toLowerCase()].sort();
  return `dm-${first}-${second}`;
}

function legacyDmSlug(aKey: string, bKey: string): string {
  return aKey < bKey ? `dm-${aKey}-${bKey}` : `dm-${bKey}-${aKey}`;
}

function sortAgents(agents: WorkspaceAgent[]): WorkspaceAgent[] {
  return [...agents].sort((a, b) => {
    const rankA = AGENT_ORDER[a.slug] ?? 99;
    const rankB = AGENT_ORDER[b.slug] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name);
  });
}

function sortChannels(channels: WorkspaceChannel[]): WorkspaceChannel[] {
  const kindRank: Record<WorkspaceChannel["kind"], number> = {
    general: 1,
    division: 2,
    project: 3,
    dm: 4,
  };

  return [...channels].sort((a, b) => {
    if (kindRank[a.kind] !== kindRank[b.kind]) {
      return kindRank[a.kind] - kindRank[b.kind];
    }
    const orderCmp = compareSortOrder(a.sort_order, b.sort_order);
    if (orderCmp !== 0) {
      return orderCmp;
    }
    if (a.kind === "general") {
      const rankA = GENERAL_CHANNEL_ORDER[a.slug] ?? 99;
      const rankB = GENERAL_CHANNEL_ORDER[b.slug] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
    }
    if (a.kind === "division") {
      const rankA = a.agent ? (AGENT_ORDER[a.agent.slug] ?? 99) : 99;
      const rankB = b.agent ? (AGENT_ORDER[b.agent.slug] ?? 99) : 99;
      if (rankA !== rankB) return rankA - rankB;
    }
    return a.name.localeCompare(b.name);
  });
}

function sortAgentDmItems(items: WorkspaceAgentDmItem[]): WorkspaceAgentDmItem[] {
  return [...items].sort((a, b) => {
    const aFirst = a.participants[0] ? (AGENT_ORDER[a.participants[0].slug] ?? 99) : 99;
    const bFirst = b.participants[0] ? (AGENT_ORDER[b.participants[0].slug] ?? 99) : 99;
    if (aFirst !== bFirst) return aFirst - bFirst;
    const aSecond = a.participants[1] ? (AGENT_ORDER[a.participants[1].slug] ?? 99) : 99;
    const bSecond = b.participants[1] ? (AGENT_ORDER[b.participants[1].slug] ?? 99) : 99;
    if (aSecond !== bSecond) return aSecond - bSecond;
    return a.label.localeCompare(b.label, "id");
  });
}

function mapRawShellInboxRow(
  row: RawShellInboxRow,
  agentById: Map<string, WorkspaceAgent>
): ShellUnreadInboxItem {
  const proj = Array.isArray(row.project) ? row.project[0] : row.project;
  const tsk = Array.isArray(row.task) ? row.task[0] : row.task;
  const ag = agentById.get(row.agent_id) ?? null;
  const sourceType: InboxSourceType =
    row.source_type === "handoff"
      ? "handoff"
      : row.source_type === "approval_decision"
        ? "approval_decision"
        : "task";
  const meta =
    row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
      ? row.metadata
      : {};
  const decisionKey =
    typeof meta.decision === "string" &&
    (meta.decision === "approved" ||
      meta.decision === "rejected" ||
      meta.decision === "revision_requested")
      ? (meta.decision as ApprovalStatus)
      : null;
  const approvalTitle =
    typeof meta.title === "string" && meta.title.trim() !== ""
      ? meta.title
      : "Keputusan Persetujuan";

  return {
    id: row.id,
    agent_id: row.agent_id,
    agent_slug: ag?.slug ?? null,
    agent_name: ag?.name ?? null,
    source_type: sourceType,
    task_title:
      sourceType === "approval_decision"
        ? approvalTitle
        : (tsk?.title ?? "Tugas proyek"),
    project_name:
      sourceType === "approval_decision"
        ? (decisionKey ? APPROVAL_STATUS_LABELS[decisionKey] : "Persetujuan")
        : (proj?.name ?? "Proyek"),
    created_at: row.created_at,
  };
}

export interface FetchOwnerAgentDmChannelsOptions {
  preloadedDmChannels?: Array<{ id: string; slug: string; name: string }>;
  preloadedMemberRows?: Array<{ channel_id: string; user_id: string }>;
  preloadedActiveUsers?: WorkspaceActiveUser[];
}

export async function fetchOwnerAgentDmChannels(
  supabase: Awaited<ReturnType<typeof getCurrentProfile>>["supabase"],
  ownerUserId: string,
  activeAgentById: Map<string, WorkspaceAgent>,
  avatarMaps: WorkspaceAvatarMaps,
  options?: FetchOwnerAgentDmChannelsOptions
): Promise<WorkspaceAgentDmItem[]> {
  let rawDmChannels: Array<{ id: string; slug: string; name: string }>;
  if (options?.preloadedDmChannels !== undefined) {
    rawDmChannels = options.preloadedDmChannels;
  } else {
    const { data: dmChannelRows } = await supabase
      .from("channels")
      .select("id, slug, name")
      .eq("kind", "dm")
      .eq("is_archived", false)
      .limit(CHANNELS_LIMIT);
    rawDmChannels = (dmChannelRows ?? []) as Array<{
      id: string;
      slug: string;
      name: string;
    }>;
  }

  if (rawDmChannels.length === 0) {
    return [];
  }

  const dmChannelIds = rawDmChannels.map((ch) => ch.id);
  let rawMembers: Array<{ channel_id: string; user_id: string }>;
  if (options?.preloadedMemberRows !== undefined) {
    const dmIdSet = new Set(dmChannelIds);
    rawMembers = options.preloadedMemberRows.filter((m) =>
      dmIdSet.has(m.channel_id)
    );
  } else {
    const { data: memberRows } = await supabase
      .from("channel_members")
      .select("channel_id, user_id")
      .in("channel_id", dmChannelIds)
      .limit(CHANNEL_MEMBERS_LIMIT);
    rawMembers = (memberRows ?? []) as Array<{
      channel_id: string;
      user_id: string;
    }>;
  }

  if (rawMembers.length === 0) {
    return [];
  }

  type RawMemberUser = {
    id: string;
    role: string;
    agent_id: string | null;
    full_name: string;
  };
  const userById = new Map<string, RawMemberUser>();
  for (const activeUser of options?.preloadedActiveUsers ?? []) {
    userById.set(activeUser.id, {
      id: activeUser.id,
      role: activeUser.role,
      agent_id: activeUser.agent_id,
      full_name: activeUser.full_name,
    });
  }

  const uniqueUserIds = Array.from(new Set(rawMembers.map((m) => m.user_id)));
  const missingUserIds = uniqueUserIds.filter((id) => !userById.has(id));

  if (missingUserIds.length > 0) {
    const { data: userRows } = await supabase
      .from("users")
      .select("id, role, agent_id, full_name")
      .in("id", missingUserIds)
      .limit(AGENTS_LIMIT);

    for (const u of (userRows ?? []) as RawMemberUser[]) {
      userById.set(u.id, u);
    }
  }

  const missingAgentIds = Array.from(
    new Set(
      uniqueUserIds
        .map((uid) => userById.get(uid)?.agent_id ?? null)
        .filter(
          (id): id is string =>
            typeof id === "string" && id.length > 0 && !activeAgentById.has(id)
        )
    )
  );

  const allAgentById = new Map(activeAgentById);
  if (missingAgentIds.length > 0) {
    const { data: extraAgents } = await withPlatformColumnFallback(
      () =>
        supabase
          .from("agents")
          .select("id, slug, name, platform, division, description, brand_color, is_orchestrator")
          .in("id", missingAgentIds)
          .limit(AGENTS_LIMIT),
      () =>
        supabase
          .from("agents")
          .select("id, slug, name, division, description, brand_color, is_orchestrator")
          .in("id", missingAgentIds)
          .limit(AGENTS_LIMIT)
    );
    for (const ag of (extraAgents ?? []) as WorkspaceAgent[]) {
      allAgentById.set(ag.id, {
        ...ag,
        avatar_url: avatarMaps.byAgentId[ag.id] ?? null,
      });
    }
  }

  const membersByChannelId = new Map<string, RawMemberUser[]>();
  for (const row of rawMembers) {
    const memberUser = userById.get(row.user_id);
    if (!memberUser) continue;
    const list = membersByChannelId.get(row.channel_id) ?? [];
    list.push(memberUser);
    membersByChannelId.set(row.channel_id, list);
  }

  const items: WorkspaceAgentDmItem[] = [];
  for (const ch of rawDmChannels) {
    const members = membersByChannelId.get(ch.id) ?? [];
    if (members.length < 2) continue;
    const includesOwner = members.some(
      (m) => m.id === ownerUserId || m.role === "owner"
    );
    if (includesOwner) continue;

    const participantMap = new Map<string, WorkspaceAgent>();
    for (const m of members) {
      if (!m.agent_id) continue;
      const ag = allAgentById.get(m.agent_id);
      if (ag) {
        participantMap.set(ag.id, ag);
      }
    }

    const participants = sortAgents(Array.from(participantMap.values()));
    const label = formatAgentDmLabel(participants, ch.name);

    items.push({
      id: ch.id,
      slug: ch.slug,
      name: ch.name,
      label,
      participants,
    });
  }

  return sortAgentDmItems(items);
}

async function fetchBatchChannelMemberAgentIdsForOperator(
  supabase: Awaited<ReturnType<typeof getCurrentProfile>>["supabase"],
  channelIds: string[]
): Promise<Record<string, string[]>> {
  const result: Record<string, string[]> = {};
  for (const id of channelIds) {
    result[id] = [];
  }
  if (channelIds.length === 0) {
    return result;
  }

  // Coba RPC batch aditif terlebih dahulu (1 panggilan untuk semua kanal).
  const batchRes = await supabase.rpc("get_channels_member_agent_ids", {
    p_channel_ids: channelIds,
  });

  if (!batchRes.error && Array.isArray(batchRes.data)) {
    const setsByChannel = new Map<string, Set<string>>();
    for (const id of channelIds) {
      setsByChannel.set(id, new Set<string>());
    }
    for (const row of batchRes.data as Array<{
      channel_id?: string | null;
      agent_id?: string | null;
    }>) {
      if (
        typeof row.channel_id === "string" &&
        typeof row.agent_id === "string" &&
        row.agent_id.length > 0
      ) {
        setsByChannel.get(row.channel_id)?.add(row.agent_id);
      }
    }
    for (const [channelId, idSet] of setsByChannel) {
      result[channelId] = Array.from(idSet);
    }
    return result;
  }

  // Fallback aman bila migrasi RPC batch belum diterapkan di database target.
  const entries = await Promise.all(
    channelIds.map(async (channelId) => {
      const { data } = await supabase.rpc("get_channel_member_agent_ids", {
        p_channel_id: channelId,
      });
      const ids = Array.from(
        new Set(
          ((data ?? []) as Array<{ agent_id: string | null }>)
            .map((row) => row.agent_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0)
        )
      );
      return [channelId, ids] as const;
    })
  );

  return Object.fromEntries(entries);
}

/**
 * Konteks shell internal per request (di-dedupe dengan React cache()) agar
 * layout dan halaman turunan (kanal, DM, proyek) tidak memuat ulang data shell
 * yang sama dalam satu HTTP request.
 */
export const getWorkspaceShellContext = cache(
  async (): Promise<WorkspaceShellContext> => {
    const { supabase, user, profile } = await getCurrentProfile();

    if (!user || !profile) {
      return {
        shell: EMPTY_SHELL_DATA,
        avatarMaps: EMPTY_AVATAR_MAPS,
        ownerTokenSignals: [],
        channelActivitiesTruncated: false,
        dmChannels: [],
      };
    }

    const isOwner = profile.role === "owner";
    const now = new Date();
    const todayWita = getTodayWitaDate(now);

    const [
      channelsRes,
      agentsRes,
      operatorDmTargetsRes,
      shellUnreadInboxRes,
      recentReportsRes,
      routinesRes,
      channelUnread,
      pendingApprovalsCount,
      unreadNotificationsCount,
      rawPresenceRes,
      channelActivitiesRes,
      activeUsersBundle,
      overdueTasksCount,
      recentErrors24hCount,
      ownerTokensRes,
    ] = await Promise.all([
      supabase
        .from("channels")
        .select(
          "id, slug, name, description, kind, agent_id, project_id, owner_only_write, sort_order, project:projects!channels_project_id_fkey(status, archived_at)"
        )
        .eq("is_archived", false)
        .limit(CHANNELS_LIMIT)
        .then(async (res) => {
          if (!res.error) return res;
          const noSortOrderRes = await supabase
            .from("channels")
            .select(
              "id, slug, name, description, kind, agent_id, project_id, owner_only_write, project:projects!channels_project_id_fkey(status, archived_at)"
            )
            .eq("is_archived", false)
            .limit(CHANNELS_LIMIT);
          if (!noSortOrderRes.error) return noSortOrderRes;
          const fallbackRes = await supabase
            .from("channels")
            .select(
              "id, slug, name, description, kind, agent_id, project_id, owner_only_write, project:projects!channels_project_id_fkey(status)"
            )
            .eq("is_archived", false)
            .limit(CHANNELS_LIMIT);
          if (!fallbackRes.error) return fallbackRes;
          return supabase
            .from("channels")
            .select("id, slug, name, description, kind, agent_id, project_id")
            .eq("is_archived", false)
            .limit(CHANNELS_LIMIT);
        }),
      withPlatformColumnFallback(
        () =>
          supabase
            .from("agents")
            .select("id, slug, name, platform, division, description, brand_color, is_orchestrator")
            .eq("is_active", true)
            .limit(AGENTS_LIMIT),
        () =>
          supabase
            .from("agents")
            .select("id, slug, name, division, description, brand_color, is_orchestrator")
            .eq("is_active", true)
            .limit(AGENTS_LIMIT)
      ),
      // Untuk Owner, target DM identik dengan daftar agent aktif (menghemat 1 RPC).
      // Untuk Operator, tetap memakai RPC SECURITY DEFINER karena RLS agents hanya menampilkan agent miliknya.
      isOwner
        ? Promise.resolve({ data: null })
        : supabase.rpc("list_dm_targets"),
      isOwner
        ? supabase
            .from("agent_inbox_items")
            .select(
              `
              id,
              agent_id,
              source_type,
              source_id,
              metadata,
              created_at,
              project:projects!agent_inbox_items_project_id_fkey(id, name, status, archived_at),
              task:tasks!agent_inbox_items_task_id_fkey(id, title, archived_at)
            `
            )
            .eq("status", "unread")
            .order("created_at", { ascending: false })
            .limit(10)
        : profile.agent_id
          ? supabase
              .from("agent_inbox_items")
              .select(
                `
                id,
                agent_id,
                source_type,
                source_id,
                metadata,
                created_at,
                project:projects!agent_inbox_items_project_id_fkey(id, name, status, archived_at),
                task:tasks!agent_inbox_items_task_id_fkey(id, title, archived_at)
              `,
                { count: "exact" }
              )
              .eq("agent_id", profile.agent_id)
              .eq("status", "unread")
              .order("created_at", { ascending: false })
              .limit(10)
          : Promise.resolve({ data: null, count: 0 }),
      supabase
        .from("daily_reports")
        .select(DAILY_REPORT_SHELL_SELECT)
        .order("report_date", { ascending: false })
        .order("updated_at", { ascending: false })
        .limit(15),
      supabase
        .from("recurring_task_templates")
        .select("id, title, is_active, sort_order, created_at")
        .order("created_at", { ascending: true })
        .limit(50)
        .then(async (res) => {
          if (!res.error) return res;
          return supabase
            .from("recurring_task_templates")
            .select("id, title, is_active, created_at")
            .order("created_at", { ascending: true })
            .limit(50);
        }),
      fetchChannelUnreadCounts(supabase, profile.id),
      fetchPendingApprovalsCount(supabase),
      fetchUnreadUrgentNotificationCount(supabase),
      supabase
        .from("user_presence")
        .select("user_id, agent_id, last_seen")
        .order("last_seen", { ascending: false })
        .limit(PRESENCE_LIMIT),
      fetchAccessibleChannelActivities(supabase, now.getTime()),
      fetchWorkspaceActiveUsers(supabase),
      isOwner
        ? fetchOverdueProjectTasksCount(supabase, todayWita)
        : Promise.resolve(0),
      isOwner ? fetchRecentErrors24hCount(supabase, now) : Promise.resolve(0),
      isOwner
        ? fetchOwnerAgentTokenSignals(supabase).catch(() => ({
            tokens: [] as AgentTokenSignal[],
            error: "tokens query failed",
          }))
        : Promise.resolve({ tokens: [] as AgentTokenSignal[], error: null }),
    ]);

    const avatarMaps = activeUsersBundle.avatarMaps;
    const rawAgents = (agentsRes.data ?? []) as WorkspaceAgent[];
    const agents = sortAgents(
      rawAgents.map((agent) => ({
        ...agent,
        avatar_url: avatarMaps.byAgentId[agent.id] ?? null,
      }))
    );
    const agentById = new Map(agents.map((agent) => [agent.id, agent]));

    const agentPresence = buildTeamPresenceItems(
      agents,
      (rawPresenceRes.data ?? []) as RawPresenceRow[],
      now.getTime()
    );

    const allRawChannels = (channelsRes.data ?? []) as RawChannelRow[];
    const rawNonDmChannels = allRawChannels.filter((ch) => ch.kind !== "dm");
    const rawDmChannels = allRawChannels.filter((ch) => ch.kind === "dm");

    const channels = sortChannels(
      rawNonDmChannels
        .filter(
          (channel) =>
            channel.kind !== "division" ||
            channel.agent_id === null ||
            agentById.has(channel.agent_id)
        )
        .map((channel) => {
          const linkedProject = Array.isArray(channel.project)
            ? (channel.project[0] ?? null)
            : (channel.project ?? null);
          const projectArchived =
            channel.kind === "project" &&
            Boolean(
              linkedProject &&
                (linkedProject.archived_at || linkedProject.status === "archived")
            );
          return {
            id: channel.id,
            slug: channel.slug,
            name: channel.name,
            description: channel.description,
            kind: channel.kind,
            agent_id: channel.agent_id,
            project_id: channel.project_id,
            project_archived: projectArchived,
            owner_only_write: Boolean(channel.owner_only_write),
            sort_order:
              typeof channel.sort_order === "number" ? channel.sort_order : null,
            agent: channel.agent_id
              ? (agentById.get(channel.agent_id) ?? null)
              : null,
          };
        })
    );

    // Batch keanggotaan kanal:
    // - Owner: 1 query channel_members untuk seluruh kanal (non-DM + DM), digabung
    //   di memori dengan daftar activeUsers yang sudah dimuat (mengganti N RPC + 3 query DM).
    // - Operator: 1 RPC batch get_channels_member_agent_ids (dengan fallback aman).
    let channelMemberAgentIds: Record<string, string[]> = {};
    const channelMemberRoles: Record<string, Record<string, string>> = {};
    let agentDmChannels: WorkspaceAgentDmItem[] = [];
    // Slug channel DM yang sudah ada per pasangan user (T-04), hanya untuk
    // channel yang anggotanya tepat 2 user pasangan itu.
    const existingDmSlugByPairKey: Record<string, string> = {};

    if (isOwner) {
      const nonDmChannelIds = channels.map((ch) => ch.id);
      const allTargetChannelIds = [
        ...nonDmChannelIds,
        ...rawDmChannels.map((ch) => ch.id),
      ];

      let allMemberRows: Array<{
        channel_id: string;
        user_id: string;
        role_label?: string | null;
      }> = [];
      if (allTargetChannelIds.length > 0) {
        const primaryRes = await supabase
          .from("channel_members")
          .select("channel_id, user_id, role_label")
          .in("channel_id", allTargetChannelIds)
          .limit(CHANNEL_MEMBERS_LIMIT);

        if (primaryRes.error) {
          const fallbackRes = await supabase
            .from("channel_members")
            .select("channel_id, user_id")
            .in("channel_id", allTargetChannelIds)
            .limit(CHANNEL_MEMBERS_LIMIT);
          allMemberRows = (fallbackRes.data ?? []) as Array<{
            channel_id: string;
            user_id: string;
          }>;
        } else {
          allMemberRows = (primaryRes.data ?? []) as Array<{
            channel_id: string;
            user_id: string;
            role_label?: string | null;
          }>;
        }
      }

      const activeUserById = new Map(
        activeUsersBundle.users.map((u) => [u.id, u])
      );
      const memberSetByChannel = new Map<string, Set<string>>();
      for (const chId of nonDmChannelIds) {
        memberSetByChannel.set(chId, new Set<string>());
      }
      for (const row of allMemberRows) {
        const targetSet = memberSetByChannel.get(row.channel_id);
        if (!targetSet) continue;
        const memberUser = activeUserById.get(row.user_id);
        if (
          memberUser &&
          memberUser.role === "operator" &&
          typeof memberUser.agent_id === "string" &&
          memberUser.agent_id.length > 0
        ) {
          targetSet.add(memberUser.agent_id);
          if (typeof row.role_label === "string" && row.role_label.trim().length > 0) {
            if (!channelMemberRoles[row.channel_id]) {
              channelMemberRoles[row.channel_id] = {};
            }
            channelMemberRoles[row.channel_id][memberUser.agent_id] =
              row.role_label.trim();
          }
        }
      }
      channelMemberAgentIds = Object.fromEntries(
        Array.from(memberSetByChannel.entries()).map(([chId, idSet]) => [
          chId,
          Array.from(idSet),
        ])
      );

      if (allMemberRows.length < CHANNEL_MEMBERS_LIMIT) {
        const dmMemberIdsByChannel = new Map<string, Set<string>>();
        for (const ch of rawDmChannels) {
          dmMemberIdsByChannel.set(ch.id, new Set<string>());
        }
        for (const row of allMemberRows) {
          dmMemberIdsByChannel.get(row.channel_id)?.add(row.user_id);
        }
        for (const ch of rawDmChannels) {
          const memberIds = Array.from(
            dmMemberIdsByChannel.get(ch.id) ?? []
          );
          if (memberIds.length === 2) {
            existingDmSlugByPairKey[dmPairKey(memberIds[0], memberIds[1])] =
              ch.slug;
          }
        }
      }

      agentDmChannels =
        rawDmChannels.length > 0
          ? await fetchOwnerAgentDmChannels(
              supabase,
              user.id,
              agentById,
              avatarMaps,
              {
                preloadedDmChannels: rawDmChannels,
                preloadedMemberRows: allMemberRows,
                preloadedActiveUsers: activeUsersBundle.users,
              }
            )
          : [];
    } else {
      channelMemberAgentIds = await fetchBatchChannelMemberAgentIdsForOperator(
        supabase,
        channels.map((ch) => ch.id)
      );
    }

    const dmTargets: WorkspaceDmTarget[] = isOwner
      ? agents
          .filter((agent) => agent.slug !== "owner")
          .map((agent) => {
            // Operator aktif paling awal untuk agent ini, sama seperti yang
            // dipilih RPC get_or_create_dm_channel (activeUsers terurut
            // created_at menaik). Tanpa operator, DM belum bisa dibuat dan
            // slug legacy dipertahankan sebagai penunjuk sementara.
            const operatorUserId =
              activeUsersBundle.users.find(
                (candidate) =>
                  candidate.role === "operator" &&
                  candidate.agent_id === agent.id
              )?.id ?? null;
            return {
              target_key: agent.slug,
              display_name: formatAgentDisplayName(agent),
              platform: agent.platform ?? null,
              subtitle: agent.division,
              brand_color: agent.brand_color,
              is_owner: false,
              is_orchestrator: agent.is_orchestrator,
              dm_slug: operatorUserId
                ? (existingDmSlugByPairKey[
                    dmPairKey(profile.id, operatorUserId)
                  ] ?? canonicalDmSlug(profile.id, operatorUserId))
                : legacyDmSlug("owner", agent.slug),
              avatar_url:
                avatarMaps.byAgentSlug[agent.slug] ?? agent.avatar_url ?? null,
            };
          })
      : ((operatorDmTargetsRes.data ?? []) as WorkspaceDmTarget[]).map(
          (target) => ({
            ...target,
            display_name: target.is_owner
              ? target.display_name
              : formatAgentDisplayName({
                  name: target.display_name,
                  slug: target.target_key,
                }),
            avatar_url: target.is_owner
              ? avatarMaps.ownerAvatarUrl
              : (avatarMaps.byAgentSlug[target.target_key] ?? null),
          })
        );

    const rawInboxRows = (
      (shellUnreadInboxRes.data ?? []) as unknown as RawShellInboxRow[]
    ).filter((row) => {
      if (row.source_type === "approval_decision") return true;
      const proj = Array.isArray(row.project) ? row.project[0] : row.project;
      const tsk = Array.isArray(row.task) ? row.task[0] : row.task;
      if (tsk?.archived_at) return false;
      if (proj && (proj.archived_at || proj.status === "archived")) return false;
      return true;
    });
    const initialUnreadInboxItems: ShellUnreadInboxItem[] = rawInboxRows.map((row) =>
      mapRawShellInboxRow(row, agentById)
    );
    let inboxUnreadCount = 0;
    if (!isOwner && profile.agent_id) {
      const exactCount =
        "count" in shellUnreadInboxRes && typeof shellUnreadInboxRes.count === "number"
          ? Math.min(shellUnreadInboxRes.count, initialUnreadInboxItems.length)
          : initialUnreadInboxItems.length;
      inboxUnreadCount = exactCount;
    }

    const rawReports = (recentReportsRes.data ?? []) as unknown as RawShellDailyReportRow[];
    const recentReports: ShellRecentReportItem[] = rawReports.map((row) => {
      const rawAgent = Array.isArray(row.agent) ? row.agent[0] : row.agent;
      const fallbackAgent = agentById.get(row.agent_id) ?? null;
      return {
        id: row.id,
        report_date: row.report_date,
        agent_id: row.agent_id,
        agent_slug: rawAgent?.slug ?? fallbackAgent?.slug ?? null,
        agent_name: rawAgent?.name ?? fallbackAgent?.name ?? "Agent",
        brand_color: rawAgent?.brand_color ?? fallbackAgent?.brand_color ?? null,
      };
    });

    const shellPendingApprovalsCount = isOwner ? pendingApprovalsCount : 0;

    // Badge lonceng memakai definisi tunggal: Perlu Keputusanmu + Butuh Perhatian,
    // seluruh input sudah dimuat di wave pertama sehingga tidak memicu query tambahan.
    const urgentUnreadCount = await fetchBellBadgeCount(supabase, {
      now,
      isOwner,
      userId: profile.id,
      preloadedPendingApprovals: pendingApprovalsCount,
      preloadedUnreadNotifications: unreadNotificationsCount,
      preloadedPresence: agentPresence,
      preloadedChannelActivities: channelActivitiesRes.activitiesByChannelSlug,
      preloadedReports: rawReports.map((r) => ({
        report_date: r.report_date,
        blockers_text: r.blockers_text,
        owner_read_at: r.owner_read_at ?? null,
      })),
      preloadedTokens: isOwner ? ownerTokensRes.tokens : undefined,
      preloadedOverdueTasks: isOwner ? overdueTasksCount : undefined,
      preloadedRecentErrors24h: isOwner ? recentErrors24hCount : undefined,
    });

    const sortedRoutines: ShellRoutineItem[] = (
      (routinesRes.data ?? []) as Array<{
        id: string;
        title: string;
        is_active: boolean;
        sort_order?: number | null;
        created_at?: string | null;
      }>
    )
      .slice()
      .sort((a, b) => {
        const orderCmp = compareSortOrder(a.sort_order, b.sort_order);
        if (orderCmp !== 0) return orderCmp;
        return (a.created_at ?? "").localeCompare(b.created_at ?? "");
      })
      .map((row) => ({
        id: row.id,
        title: row.title,
        is_active: Boolean(row.is_active),
        sort_order: typeof row.sort_order === "number" ? row.sort_order : null,
      }));

    return {
      shell: {
        profile,
        channels,
        agents,
        dmTargets,
        agentDmChannels,
        inboxUnreadCount,
        initialUnreadInboxItems,
        channelMemberAgentIds,
        channelMemberRoles,
        recentReports,
        routines: sortedRoutines,
        channelUnread,
        pendingApprovalsCount: shellPendingApprovalsCount,
        urgentUnreadCount,
        agentPresence,
        channelActivities: channelActivitiesRes.activitiesByChannelSlug,
      },
      avatarMaps,
      ownerTokenSignals: ownerTokensRes.tokens,
      channelActivitiesTruncated: channelActivitiesRes.truncated,
      dmChannels: rawDmChannels,
    };
  }
);

/**
 * Memuat data kerangka aplikasi (profil, channel, agent, daftar target DM, jumlah belum dibaca Inbox,
 * dan jumlah persetujuan menunggu khusus Owner) memakai klien sesi pengguna.
 * Di-dedupe per request melalui getWorkspaceShellContext (React cache()).
 */
export async function getWorkspaceShellData(): Promise<WorkspaceShellData> {
  const { shell } = await getWorkspaceShellContext();
  return shell;
}

/**
 * Mengambil satu channel non-DM berdasarkan slug di bawah RLS pengguna aktif.
 * Memakai cache per request dari getWorkspaceShellData sehingga tidak memuat ulang shell.
 */
export async function getVisibleChannelBySlug(
  slug: string
): Promise<WorkspaceChannel | null> {
  const { channels } = await getWorkspaceShellData();
  return channels.find((channel) => channel.slug === slug) ?? null;
}

/**
 * Membuka (atau membuat otomatis saat pertama kali dibuka) channel DM milik
 * pengguna aktif berdasarkan dm_slug kanonik.
 * Khusus Owner: bila slug adalah DM kanonis pasangan lain (mis. DM antar agent)
 * yang channel-nya SUDAH ADA di tabel channels, halaman membukanya langsung
 * dalam mode hanya lihat (readOnly = true) tanpa memanggil get_or_create_dm_channel
 * dan tanpa membuat channel baru bila belum ada.
 * Untuk Operator: slug yang tidak melibatkan dirinya selalu mengembalikan null.
 */
export async function openOrGetDmChannel(slug: string): Promise<{
  target: WorkspaceDmTarget | null;
  channel: WorkspaceChannel | null;
  readOnly: boolean;
  dmParticipants: WorkspaceAgent[];
}> {
  const [{ supabase, user, profile }, shellCtx] = await Promise.all([
    getCurrentProfile(),
    getWorkspaceShellContext(),
  ]);
  if (!user || !profile || !profile.is_active) {
    return { target: null, channel: null, readOnly: false, dmParticipants: [] };
  }

  const { dmTargets, agentDmChannels } = shellCtx.shell;
  const avatarMaps = shellCtx.avatarMaps;
  const matchedTarget =
    dmTargets.find((item) => item.dm_slug === slug) ?? null;

  if (!matchedTarget) {
    if (profile.role !== "owner" || !slug.startsWith("dm-")) {
      return { target: null, channel: null, readOnly: false, dmParticipants: [] };
    }

    // Cek terlebih dahulu dari daftar DM antar agent yang sudah dimuat shell.
    const cachedAgentDm =
      agentDmChannels.find((item) => item.slug === slug) ?? null;
    const cachedDmChannel =
      shellCtx.dmChannels.find((ch) => ch.slug === slug) ?? null;

    if (cachedAgentDm && cachedDmChannel) {
      return {
        target: null,
        channel: {
          ...cachedDmChannel,
          owner_only_write: Boolean(cachedDmChannel.owner_only_write),
          agent: null,
        },
        readOnly: true,
        dmParticipants: cachedAgentDm.participants,
      };
    }

    const existingDmChannel =
      cachedDmChannel ??
      ((
        await supabase
          .from("channels")
          .select("id, slug, name, description, kind, agent_id, project_id")
          .eq("slug", slug)
          .eq("kind", "dm")
          .eq("is_archived", false)
          .maybeSingle()
      ).data as RawChannelRow | null);

    if (!existingDmChannel) {
      return { target: null, channel: null, readOnly: false, dmParticipants: [] };
    }

    const { data: memberRows } = await supabase
      .from("channel_members")
      .select("user_id")
      .eq("channel_id", existingDmChannel.id)
      .limit(20);

    const memberUserIds = (
      (memberRows ?? []) as Array<{ user_id: string }>
    ).map((row) => row.user_id);
    const isMember = memberUserIds.includes(user.id);
    const readOnly = !isMember;

    let dmParticipants: WorkspaceAgent[] = [];
    if (memberUserIds.length > 0) {
      const { data: userRows } = await supabase
        .from("users")
        .select("id, role, agent_id")
        .in("id", memberUserIds)
        .limit(20);

      const agentIds = Array.from(
        new Set(
          ((userRows ?? []) as Array<{ agent_id: string | null }>)
            .map((u) => u.agent_id)
            .filter((id): id is string => typeof id === "string" && id.length > 0)
        )
      );

      if (agentIds.length > 0) {
        const { data: agentRows } = await withPlatformColumnFallback(
          () =>
            supabase
              .from("agents")
              .select(
                "id, slug, name, platform, division, description, brand_color, is_orchestrator"
              )
              .in("id", agentIds)
              .limit(20),
          () =>
            supabase
              .from("agents")
              .select(
                "id, slug, name, division, description, brand_color, is_orchestrator"
              )
              .in("id", agentIds)
              .limit(20)
        );

        dmParticipants = sortAgents(
          ((agentRows ?? []) as WorkspaceAgent[]).map((agent) => ({
            ...agent,
            avatar_url: avatarMaps.byAgentId[agent.id] ?? null,
          }))
        );
      }
    }

    return {
      target: null,
      channel: {
        ...existingDmChannel,
        owner_only_write: Boolean(existingDmChannel.owner_only_write),
        agent: null,
      },
      readOnly,
      dmParticipants,
    };
  }

  // Bila channel DM milik pengguna sendiri sudah ada di daftar DM shell
  // (dan bukan DM antar agent read-only), tidak perlu memanggil get_or_create_dm_channel lagi.
  const isKnownReadOnlyAgentDm = agentDmChannels.some(
    (item) => item.slug === matchedTarget.dm_slug
  );
  const existingOwnDm = !isKnownReadOnlyAgentDm
    ? (shellCtx.dmChannels.find((ch) => ch.slug === matchedTarget.dm_slug) ?? null)
    : null;

  if (existingOwnDm) {
    return {
      target: matchedTarget,
      channel: {
        ...existingOwnDm,
        owner_only_write: Boolean(existingOwnDm.owner_only_write),
        agent: null,
      },
      readOnly: false,
      dmParticipants: [],
    };
  }

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "get_or_create_dm_channel",
    {
      p_target_key: matchedTarget.target_key,
    }
  );

  if (rpcError) {
    return {
      target: matchedTarget,
      channel: null,
      readOnly: false,
      dmParticipants: [],
    };
  }

  // RPC dapat mengembalikan channel lama ber-slug legacy yang slug-nya beda
  // dari dm_slug pasangan UUID target (T-04); ambil channel lewat id hasil
  // RPC, bukan lewat slug target.
  const rpcChannelId = (
    rpcData as Array<{ channel_id?: unknown }> | null
  )?.[0]?.channel_id;
  const channelQuery = supabase
    .from("channels")
    .select("id, slug, name, description, kind, agent_id, project_id")
    .eq("kind", "dm")
    .eq("is_archived", false);
  const { data: channelRow } = await (
    typeof rpcChannelId === "string" && rpcChannelId.length > 0
      ? channelQuery.eq("id", rpcChannelId)
      : channelQuery.eq("slug", matchedTarget.dm_slug)
  ).maybeSingle();

  if (!channelRow) {
    return {
      target: matchedTarget,
      channel: null,
      readOnly: false,
      dmParticipants: [],
    };
  }

  return {
    target: matchedTarget,
    channel: {
      ...(channelRow as Omit<WorkspaceChannel, "agent">),
      agent: null,
    },
    readOnly: false,
    dmParticipants: [],
  };
}
