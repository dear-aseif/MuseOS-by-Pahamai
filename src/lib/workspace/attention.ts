import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchOwnerAgentTokenSignals,
  isAgentTokenExpired,
  type AgentTokenSignal,
} from "@/lib/agent-api/tokens";
import { computeAgentHealth } from "@/lib/workspace/agent-health";
import type { ChannelAgentActivity } from "@/lib/workspace/channel-activity";
import {
  fetchTeamPresence,
  type AgentPresenceItem,
} from "@/lib/workspace/presence";
import {
  getTodayWitaDate,
  isUnreadReportBlocker,
} from "@/lib/workspace/reports";

/**
 * Definisi tunggal angka perhatian MuseOS (dipakai seragam oleh Dashboard Owner,
 * pusat Aktivitas/Notifikasi, dan badge lonceng di shell):
 *
 * - Perlu Keputusanmu (`decisions_total`) =
 *     `pending_approvals` (semua persetujuan berstatus 'pending', semua kategori
 *     tanpa filter kategori).
 *
 * - Butuh Perhatian (`needs_attention_total`) =
 *     `overdue_tasks` (tugas proyek aktif lewat tenggat)
 *   + `report_blockers` (laporan harian hari ini WITA yang memiliki hambatan
 *     dan belum ditandai dibaca oleh Owner)
 *   + `offline_agents` (agent aktif berstatus offline menurut computeAgentHealth)
 *   + `recent_errors_24h` (catatan error server 24 jam terakhir)
 *   + `unread_notifications` (notifikasi urgen & tugas selesai belum dibaca).
 *   Catatan: untuk Operator, hanya `unread_notifications` miliknya yang dihitung.
 *
 * - Badge Lonceng (`bell_badge_total`) =
 *     `Perlu Keputusanmu + Butuh Perhatian`
 *     (= `decisions_total + needs_attention_total`).
 *
 * Catatan: "Inbox Baru" per agent adalah antrean tugas milik masing-masing agent
 * dan tidak dicampur ke angka perhatian Owner; tempatnya ada di bagian Tugas.
 */
export interface AttentionCountsInput {
  pendingApprovals: number;
  overdueTasks: number;
  reportBlockers: number;
  offlineAgents: number;
  recentErrors24h: number;
  unreadNotifications: number;
}

export interface UnifiedAttentionSummary {
  pending_approvals: number;
  overdue_tasks: number;
  report_blockers: number;
  offline_agents: number;
  recent_errors_24h: number;
  unread_notifications: number;
  /** Jumlah item "Perlu Keputusanmu" (= pending_approvals). */
  decisions_total: number;
  /** Jumlah item "Butuh Perhatian" (operasional + notifikasi belum dibaca). */
  needs_attention_total: number;
  /**
   * Angka gabungan untuk badge lonceng dan badge Aktivitas:
   * badge lonceng = Perlu Keputusanmu + Butuh Perhatian.
   */
  bell_badge_total: number;
  /** Alias kompatibilitas dengan DashboardAttention.total (= bell_badge_total). */
  total: number;
}

export function computeAttentionSummary(
  input: AttentionCountsInput
): UnifiedAttentionSummary {
  const pending_approvals = Math.max(0, input.pendingApprovals);
  const overdue_tasks = Math.max(0, input.overdueTasks);
  const report_blockers = Math.max(0, input.reportBlockers);
  const offline_agents = Math.max(0, input.offlineAgents);
  const recent_errors_24h = Math.max(0, input.recentErrors24h);
  const unread_notifications = Math.max(0, input.unreadNotifications);

  const decisions_total = pending_approvals;
  const needs_attention_total =
    overdue_tasks +
    report_blockers +
    offline_agents +
    recent_errors_24h +
    unread_notifications;
  // Badge lonceng hanya menghitung hal yang punya status terbaca/keputusan,
  // supaya hilang sesudah Owner menandai terbaca atau memutuskan.
  // Tugas lewat tenggat, agent offline, dan error adalah kondisi operasional
  // di kartu Butuh Perhatian, bukan notifikasi belum dibaca.
  const bell_badge_total =
    decisions_total + report_blockers + unread_notifications;

  return {
    pending_approvals,
    overdue_tasks,
    report_blockers,
    offline_agents,
    recent_errors_24h,
    unread_notifications,
    decisions_total,
    needs_attention_total,
    bell_badge_total,
    total: bell_badge_total,
  };
}

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function toWitaYmd(iso: string): string {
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

function pickLatestIso(
  candidates: ReadonlyArray<string | null | undefined>
): string | null {
  let latestIso: string | null = null;
  let latestMs = -Infinity;
  for (const iso of candidates) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) continue;
    if (ms > latestMs) {
      latestMs = ms;
      latestIso = iso;
    }
  }
  return latestIso;
}

const OVERDUE_TASKS_LIMIT = 500;
const ATTENTION_ACTIVITY_LIMIT = 200;
const ATTENTION_REPORTS_LIMIT = 100;

export function getStartOfWitaDayIso(witaYmd: string): string {
  const parsed = new Date(`${witaYmd}T00:00:00+08:00`);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
}

function countOfflineAgentsFromSignals(params: {
  presenceAgents: AgentPresenceItem[];
  tokens: AgentTokenSignal[];
  latestActivityByAgentId: Map<string, string>;
  now: Date;
}): number {
  const { presenceAgents, tokens, latestActivityByAgentId, now } = params;
  const tokensByAgent = new Map<string, AgentTokenSignal[]>();
  for (const token of tokens) {
    const list = tokensByAgent.get(token.agent_id) ?? [];
    list.push(token);
    tokensByAgent.set(token.agent_id, list);
  }

  let offline = 0;
  for (const presence of presenceAgents) {
    const agentTokens = tokensByAgent.get(presence.agent_id) ?? [];
    const activeTokens = agentTokens.filter(
      (t) =>
        t.is_active &&
        !t.revoked_at &&
        !isAgentTokenExpired(t.expires_at, now)
    );
    const hasActiveToken = activeTokens.length > 0;
    const tokenLastUsedAt = pickLatestIso(activeTokens.map((t) => t.last_used_at));
    const lastActivityAt = latestActivityByAgentId.get(presence.agent_id) ?? null;
    // Kehadiran operator tidak dihitung sebagai sinyal agent (15 Des 2026).
    const latestSignalAt = pickLatestIso([tokenLastUsedAt, lastActivityAt]);
    const health = computeAgentHealth({
      hasActiveToken,
      latestSignalAt,
      tokenKnown: true,
      now,
    });
    if (health.status === "offline") {
      offline += 1;
    }
  }
  return offline;
}

export interface FetchOwnerOperationalAttentionOptions {
  now?: Date;
  /**
   * Bila diisi, komponen informasi (agent offline, error 24 jam) dikurangi
   * jumlah yang sudah dilihat Owner (owner_attention_seen), jadi badge
   * lonceng hilang sesudah Owner membuka halamannya.
   */
  userId?: string;
  preloadedPresence?: AgentPresenceItem[];
  preloadedChannelActivities?: Record<string, ChannelAgentActivity[]>;
  preloadedReports?: Array<{
    report_date: string;
    blockers_text?: string | null;
    owner_read_at?: string | null;
  }>;
  preloadedTokens?: AgentTokenSignal[];
  preloadedOverdueTasks?: number;
  preloadedRecentErrors24h?: number;
}

export async function fetchOverdueProjectTasksCount(
  supabase: SupabaseClient,
  todayWita: string
): Promise<number> {
  const todayStartIso = getStartOfWitaDayIso(todayWita);
  const res = await supabase
    .from("tasks")
    .select(
      "id, due_at, project:projects!tasks_project_id_fkey(status, archived_at)"
    )
    .not("project_id", "is", null)
    .is("archived_at", null)
    .neq("status", "done")
    .not("due_at", "is", null)
    .lt("due_at", todayStartIso)
    .limit(OVERDUE_TASKS_LIMIT)
    .then(
      (r) => r,
      () => ({ data: null, error: { message: "overdue query failed" } })
    );

  type RawOverdue = {
    id: string;
    due_at: string | null;
    project:
      | { status: string; archived_at?: string | null }
      | Array<{ status: string; archived_at?: string | null }>
      | null;
  };
  return ((res.data ?? []) as unknown as RawOverdue[]).filter((row) => {
    const proj = pickSingle(row.project);
    if (!proj || proj.status === "archived" || proj.archived_at || !row.due_at) {
      return false;
    }
    return toWitaYmd(row.due_at) < todayWita;
  }).length;
}

export async function fetchRecentErrors24hCount(
  supabase: SupabaseClient,
  now: Date = new Date()
): Promise<number> {
  const since24hIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const res = await supabase
    .from("app_error_logs")
    .select("id", { count: "exact", head: true })
    .gte("created_at", since24hIso)
    .then(
      (r) => r,
      () => ({ count: 0, error: { message: "error log query failed" } })
    );

  return !res.error && typeof res.count === "number" ? res.count : 0;
}

/**
 * Menghitung komponen operasional "Butuh Perhatian" khusus Owner secara ringkas
 * (tanpa query per-kanal/per-DM dan tanpa memuat avatar). Bila data kehadiran,
 * aktivitas kanal, laporan, token, tugas lewat tenggat, atau error 24 jam sudah
 * tersedia dari pemanggil, data tersebut dipakai ulang langsung tanpa query tambahan.
 */
export async function fetchOwnerOperationalAttentionCounts(
  supabase: SupabaseClient,
  options?: FetchOwnerOperationalAttentionOptions
): Promise<{
  overdueTasks: number;
  reportBlockers: number;
  offlineAgents: number;
  recentErrors24h: number;
}> {
  const now = options?.now ?? new Date();
  const todayWita = getTodayWitaDate(now);

  const [overdueTasks, recentErrors24h, tokensRes, presenceRes, activityRes, reportsRes] =
    await Promise.all([
      typeof options?.preloadedOverdueTasks === "number"
        ? Promise.resolve(options.preloadedOverdueTasks)
        : fetchOverdueProjectTasksCount(supabase, todayWita),
      typeof options?.preloadedRecentErrors24h === "number"
        ? Promise.resolve(options.preloadedRecentErrors24h)
        : fetchRecentErrors24hCount(supabase, now),
      options?.preloadedTokens !== undefined
        ? Promise.resolve({ tokens: options.preloadedTokens, error: null })
        : fetchOwnerAgentTokenSignals(supabase).catch(() => ({
            tokens: [] as AgentTokenSignal[],
            error: "tokens query failed",
          })),
      options?.preloadedPresence
        ? Promise.resolve({ agents: options.preloadedPresence, error: null })
        : fetchTeamPresence(supabase).catch(() => ({
            agents: [] as AgentPresenceItem[],
            error: "presence query failed",
          })),
      options?.preloadedChannelActivities
        ? Promise.resolve({ data: null, error: null })
        : supabase
            .from("agent_channel_activity")
            .select("agent_id, state_updated_at")
            .order("state_updated_at", { ascending: false })
            .limit(ATTENTION_ACTIVITY_LIMIT)
            .then(
              (res) => res,
              () => ({ data: null, error: { message: "activity query failed" } })
            ),
      options?.preloadedReports
        ? Promise.resolve({ data: null, error: null })
        : supabase
            .from("daily_reports")
            .select("id, blockers_text, owner_read_at")
            .eq("report_date", todayWita)
            .limit(ATTENTION_REPORTS_LIMIT)
            .then(
              (res) => res,
              () => ({ data: null, error: { message: "reports query failed" } })
            ),
    ]);

  let reportBlockers = 0;
  if (options?.preloadedReports) {
    reportBlockers = options.preloadedReports.filter(
      (r) => r.report_date === todayWita && isUnreadReportBlocker(r)
    ).length;
  } else {
    const rows = (reportsRes.data ?? []) as Array<{
      blockers_text: string | null;
      owner_read_at?: string | null;
    }>;
    reportBlockers = rows.filter(isUnreadReportBlocker).length;
  }

  const latestActivityByAgentId = new Map<string, string>();
  if (options?.preloadedChannelActivities) {
    for (const list of Object.values(options.preloadedChannelActivities)) {
      for (const act of list) {
        const prev = latestActivityByAgentId.get(act.agent_id);
        if (
          !prev ||
          Date.parse(act.state_updated_at) > Date.parse(prev)
        ) {
          latestActivityByAgentId.set(act.agent_id, act.state_updated_at);
        }
      }
    }
  } else {
    for (const row of (activityRes.data ?? []) as Array<{
      agent_id: string;
      state_updated_at: string;
    }>) {
      if (!row.agent_id || latestActivityByAgentId.has(row.agent_id)) continue;
      latestActivityByAgentId.set(row.agent_id, row.state_updated_at);
    }
  }

  let offlineAgents = countOfflineAgentsFromSignals({
    presenceAgents: presenceRes.agents,
    tokens: tokensRes.tokens,
    latestActivityByAgentId,
    now,
  });
  let effectiveRecentErrors24h = recentErrors24h;

  if (options?.userId) {
    const seen = await fetchAttentionSeenCounts(supabase, options.userId);
    offlineAgents = Math.max(0, offlineAgents - (seen.offline_agents ?? 0));
    effectiveRecentErrors24h = Math.max(
      0,
      effectiveRecentErrors24h - (seen.recent_errors ?? 0)
    );
  }

  return {
    overdueTasks,
    reportBlockers,
    offlineAgents,
    recentErrors24h: effectiveRecentErrors24h,
  };
}

export type AttentionSeenComponent = "offline_agents" | "recent_errors";

async function fetchAttentionSeenCounts(
  supabase: SupabaseClient,
  userId: string
): Promise<Partial<Record<AttentionSeenComponent, number>>> {
  try {
    const res = await supabase
      .from("owner_attention_seen")
      .select("component, seen_count")
      .eq("user_id", userId);
    if (res.error || !res.data) return {};
    const out: Partial<Record<AttentionSeenComponent, number>> = {};
    for (const row of res.data as Array<{
      component: string;
      seen_count: number;
    }>) {
      if (row.component === "offline_agents" || row.component === "recent_errors") {
        out[row.component] = Math.max(0, row.seen_count ?? 0);
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Menandai komponen perhatian informasi sudah dilihat Owner pada jumlah
 * saat ini. Dipanggil saat Owner membuka halaman terkait (Agent untuk
 * offline, Status untuk error), supaya angka loncengnya hilang.
 */
export async function markAttentionSeen(
  supabase: SupabaseClient,
  userId: string,
  component: AttentionSeenComponent,
  currentCount: number
): Promise<void> {
  try {
    await supabase.from("owner_attention_seen").upsert(
      {
        user_id: userId,
        component,
        seen_count: Math.max(0, currentCount),
        seen_at: new Date().toISOString(),
      },
      { onConflict: "user_id,component" }
    );
  } catch {
    // Gagal menandai tidak boleh menggagalkan halaman.
  }
}
