import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchOwnerAgentTokenSignals,
  isAgentTokenExpired,
  type AgentTokenSignal,
} from "@/lib/agent-api/tokens";
import {
  fetchWorkspaceAvatarMaps,
  type WorkspaceAvatarMaps,
} from "@/lib/workspace/avatars-server";
import type {
  AgentActivityState,
  ChannelAgentActivity,
} from "@/lib/workspace/channel-activity";
import { computeEffectiveActivityDetail } from "@/lib/workspace/channel-activity";
import {
  fetchTeamPresence,
  formatLastSeenWita,
  type AgentPresenceItem,
} from "@/lib/workspace/presence";
import {
  computeAgentDisplayStatus,
  type AgentDisplayStatus,
} from "@/lib/workspace/agent-status";

export type { AgentDisplayStatus } from "@/lib/workspace/agent-status";

export type AgentHealthStatus = "connected" | "idle" | "offline";
export type AgentHealthReason = "token" | "tidak ada sinyal" | null;
export type AgentTokenState = "active" | "expired" | "revoked" | "none";

export const AGENT_HEALTH_CONNECTED_THRESHOLD_MS = 5 * 60 * 1000; // 5 menit
export const AGENT_HEALTH_IDLE_THRESHOLD_MS = 60 * 60 * 1000; // 60 menit

export interface AgentHealthAgent {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  brand_color: string;
  avatar_url?: string | null;
}

export interface ComputeAgentHealthInput {
  hasActiveToken: boolean;
  latestSignalAt: string | null;
  tokenKnown?: boolean;
  now?: Date;
}

export interface ComputeAgentHealthResult {
  status: AgentHealthStatus;
  reason: AgentHealthReason;
}

export interface AgentHealthItem {
  agent: AgentHealthAgent;
  hasActiveToken: boolean;
  tokenLastUsedAt: string | null;
  tokenLastUsedWita: string | null;
  tokenState: AgentTokenState;
  operatorLastSeenAt: string | null;
  operatorLastSeenWita: string | null;
  lastActivityState: AgentActivityState | null;
  lastActivityAt: string | null;
  lastActivityWita: string | null;
  /** Kalimat kegiatan terakhir yang masih segar (<= 120 detik), atau null. */
  lastActivityDetail: string | null;
  latestSignalAt: string | null;
  latestSignalWita: string | null;
  status: AgentHealthStatus;
  reason: AgentHealthReason;
  /** Label jujur satu-satunya untuk keadaan agent: Bekerja, Siaga,
   * atau Tidak terhubung. Tidak pernah digerakkan kehadiran operator. */
  displayStatus: AgentDisplayStatus;
}

interface RawActivityRow {
  agent_id: string;
  state: string;
  state_detail: string | null;
  state_updated_at: string;
}

function normalizeActivityState(raw: string): AgentActivityState {
  if (raw === "reading" || raw === "working" || raw === "idle") {
    return raw;
  }
  return "idle";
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

/**
 * Fungsi murni untuk menghitung status kesehatan agent berdasarkan
 * keberadaan token aktif dan cap waktu sinyal terbaru yang masuk ke MuseOS.
 */
export function computeAgentHealth(
  input: ComputeAgentHealthInput
): ComputeAgentHealthResult {
  const tokenKnown = input.tokenKnown ?? true;
  if (tokenKnown && !input.hasActiveToken) {
    return { status: "offline", reason: "token" };
  }
  if (!input.latestSignalAt) {
    return { status: "offline", reason: "tidak ada sinyal" };
  }
  const latestMs = Date.parse(input.latestSignalAt);
  if (Number.isNaN(latestMs)) {
    return { status: "offline", reason: "tidak ada sinyal" };
  }

  const nowMs = (input.now ?? new Date()).getTime();
  const diffMs = nowMs - latestMs;

  if (diffMs <= AGENT_HEALTH_CONNECTED_THRESHOLD_MS) {
    return { status: "connected", reason: null };
  }
  if (diffMs <= AGENT_HEALTH_IDLE_THRESHOLD_MS) {
    return { status: "idle", reason: null };
  }
  return { status: "offline", reason: null };
}

const AGENT_HEALTH_ACTIVITY_LIMIT = 200;

export interface FetchAgentHealthOptions {
  tokens?: AgentTokenSignal[];
  now?: Date;
}

export interface FetchChannelAgentHealthOptions {
  isOwner: boolean;
  now?: Date;
  eligibleAgentIds?: string[];
  preloadedPresence?: AgentPresenceItem[];
  preloadedChannelActivities?: Record<string, ChannelAgentActivity[]>;
  preloadedActivitiesTruncated?: boolean;
  preloadedTokens?: AgentTokenSignal[];
  preloadedAvatarMaps?: WorkspaceAvatarMaps;
}

/**
 * Baris terbaru per agent menentukan state dan waktu aktivitas terakhir,
 * tetapi kalimat kegiatannya diambil dari baris segar terbaru di channel
 * mana pun: baris terbaru bisa saja idle (misalnya sesudah agent mengirim
 * pesan di satu channel) sementara agent masih bekerja dengan kalimat
 * detail di channel lain. Baris diurutkan menurun berdasarkan
 * state_updated_at, jadi detail pertama yang segar adalah yang terbaru.
 */
function buildLatestActivityMap(
  rows: RawActivityRow[],
  nowMs: number
): Map<
  string,
  {
    state: AgentActivityState;
    state_detail: string | null;
    state_updated_at: string;
  }
> {
  const map = new Map<
    string,
    {
      state: AgentActivityState;
      state_detail: string | null;
      state_updated_at: string;
    }
  >();
  for (const row of rows) {
    if (!row.agent_id) continue;
    const existing = map.get(row.agent_id);
    if (!existing) {
      map.set(row.agent_id, {
        state: normalizeActivityState(row.state),
        state_detail: null,
        state_updated_at: row.state_updated_at,
      });
    }
    const entry = map.get(row.agent_id)!;
    if (entry.state_detail === null) {
      const freshDetail = computeEffectiveActivityDetail(
        normalizeActivityState(row.state),
        row.state_detail,
        row.state_updated_at,
        nowMs
      );
      if (freshDetail) entry.state_detail = freshDetail;
    }
  }
  return map;
}

function buildTokensByAgentMap(
  tokens: AgentTokenSignal[]
): Map<string, AgentTokenSignal[]> {
  const map = new Map<string, AgentTokenSignal[]>();
  for (const token of tokens) {
    const list = map.get(token.agent_id) ?? [];
    list.push(token);
    map.set(token.agent_id, list);
  }
  return map;
}

function buildAgentHealthItem(params: {
  presence: AgentPresenceItem;
  avatarUrl: string | null;
  agentTokens: AgentTokenSignal[];
  latestActivity: {
    state: AgentActivityState;
    state_detail: string | null;
    state_updated_at: string;
  } | null;
  tokenKnown: boolean;
  now: Date;
}): AgentHealthItem {
  const { presence, avatarUrl, agentTokens, latestActivity, tokenKnown, now } =
    params;
  const activeTokens = tokenKnown
    ? agentTokens.filter(
        (t) =>
          t.is_active &&
          !t.revoked_at &&
          !isAgentTokenExpired(t.expires_at, now)
      )
    : [];
  const hasActiveToken = activeTokens.length > 0;
  const hasExpiredToken = tokenKnown
    ? agentTokens.some(
        (t) =>
          t.is_active &&
          !t.revoked_at &&
          isAgentTokenExpired(t.expires_at, now)
      )
    : false;
  const tokenState: AgentTokenState = !tokenKnown
    ? "none"
    : hasActiveToken
      ? "active"
      : hasExpiredToken
        ? "expired"
        : agentTokens.length > 0
          ? "revoked"
          : "none";

  const tokenLastUsedAt = tokenKnown
    ? pickLatestIso(activeTokens.map((t) => t.last_used_at))
    : null;
  const operatorLastSeenAt = presence.last_seen;
  const lastActivityState = latestActivity?.state ?? null;
  const lastActivityAt = latestActivity?.state_updated_at ?? null;
  // Kalimat kegiatan sudah dihitung segar di buildLatestActivityMap
  // (aturan kesegaran 120 detik yang sama dengan channel-activity.ts).
  // Bila tidak ada yang segar, jangan tampilkan apa pun.
  const lastActivityDetail = latestActivity?.state_detail ?? null;

  // Sinyal kesehatan hanya dari agentnya sendiri (token dipakai doorbell
  // dan aktivitas kanal). Kehadiran operator membuka web MuseOS sengaja
  // TIDAK dihitung: tab operator yang terbuka tidak boleh membuat agent
  // yang mati terlihat hidup, dan tab tertutup tidak boleh membuat agent
  // sehat terlihat offline (keputusan Owner 15 Des 2026).
  const latestSignalAt = pickLatestIso([tokenLastUsedAt, lastActivityAt]);

  const { status, reason } = computeAgentHealth({
    hasActiveToken,
    latestSignalAt,
    tokenKnown,
    now,
  });

  return {
    agent: {
      id: presence.agent_id,
      slug: presence.agent_slug,
      name: presence.agent_name,
      platform: presence.agent_platform ?? null,
      brand_color: presence.brand_color,
      avatar_url: avatarUrl,
    },
    hasActiveToken,
    tokenLastUsedAt,
    tokenLastUsedWita: formatLastSeenWita(tokenLastUsedAt),
    tokenState,
    operatorLastSeenAt,
    operatorLastSeenWita:
      presence.last_seen_wita ?? formatLastSeenWita(operatorLastSeenAt),
    lastActivityState,
    lastActivityAt,
    lastActivityWita: formatLastSeenWita(lastActivityAt),
    lastActivityDetail,
    latestSignalAt,
    latestSignalWita: formatLastSeenWita(latestSignalAt),
    status,
    reason,
    displayStatus: computeAgentDisplayStatus({
      // Bila token tidak diketahui (pemanggil bukan Owner), jangan hukum
      // statusnya; sinyal agent tetap menentukan Siaga atau tidak.
      hasActiveToken: tokenKnown ? hasActiveToken : true,
      latestAgentSignalAt: latestSignalAt,
      lastActivityState,
      lastActivityAt,
      now,
    }),
  };
}

/**
 * Memuat ringkasan kesehatan seluruh agent aktif (khusus halaman Status Owner)
 * dari sinyal agent yang masuk ke MuseOS: token API agent dan
 * aktivitas kanal terbaru agent (kehadiran operator hanya ditampilkan
 * terpisah, tidak menggerakkan status) (di bawah RLS sesi Owner).
 * Tidak pernah mengembalikan nilai token, hash, maupun prefix token.
 */
export async function fetchAgentHealth(
  supabase: SupabaseClient,
  options?: FetchAgentHealthOptions
): Promise<{ items: AgentHealthItem[]; error: string | null }> {
  const [presenceRes, activityRes, tokensRes, avatarMaps] = await Promise.all([
    fetchTeamPresence(supabase),
    supabase
      .from("agent_channel_activity")
      .select("agent_id, state, state_detail, state_updated_at")
      .order("state_updated_at", { ascending: false })
      .limit(AGENT_HEALTH_ACTIVITY_LIMIT),
    options?.tokens !== undefined
      ? Promise.resolve({ tokens: options.tokens, error: null })
      : fetchOwnerAgentTokenSignals(supabase),
    fetchWorkspaceAvatarMaps(supabase),
  ]);

  const errorMessage =
    presenceRes.error ??
    activityRes.error?.message ??
    tokensRes.error ??
    null;

  const latestActivityByAgentId = buildLatestActivityMap(
    (activityRes.data ?? []) as unknown as RawActivityRow[],
    (options?.now ?? new Date()).getTime()
  );
  const tokensByAgentId = buildTokensByAgentMap(tokensRes.tokens);
  const now = options?.now ?? new Date();

  const items: AgentHealthItem[] = presenceRes.agents.map((presence) =>
    buildAgentHealthItem({
      presence,
      avatarUrl: avatarMaps.byAgentId[presence.agent_id] ?? null,
      agentTokens: tokensByAgentId.get(presence.agent_id) ?? [],
      latestActivity: latestActivityByAgentId.get(presence.agent_id) ?? null,
      tokenKnown: true,
      now,
    })
  );

  return { items, error: errorMessage };
}

function flattenChannelActivitiesToRawRows(
  activitiesBySlug: Record<string, ChannelAgentActivity[]>
): RawActivityRow[] {
  const rows: RawActivityRow[] = [];
  for (const list of Object.values(activitiesBySlug)) {
    for (const item of list) {
      rows.push({
        agent_id: item.agent_id,
        state: item.state,
        state_detail: item.state_detail,
        state_updated_at: item.state_updated_at,
      });
    }
  }
  rows.sort((a, b) => Date.parse(b.state_updated_at) - Date.parse(a.state_updated_at));
  return rows;
}

/**
 * Memuat ringkasan kesehatan khusus agent yang menjadi anggota sebuah channel
 * (atau agent lawan bicara pada DM) berdasarkan get_channel_member_agent_ids.
 * Bila pemanggil bukan Owner (isOwner = false), aturan token dilewati penuh
 * (tokenKnown = false) karena data token hanya dapat dibaca sesi Owner.
 * Data shell yang sudah dimuat (anggota kanal, kehadiran, aktivitas, token,
 * avatar) dapat disuntikkan lewat options untuk mencegah query berulang.
 */
export async function fetchChannelAgentHealth(
  supabase: SupabaseClient,
  channelId: string,
  options: FetchChannelAgentHealthOptions
): Promise<{ items: AgentHealthItem[]; error: string | null }> {
  const tokenKnown = options.isOwner;
  const hasPreloadedEligible = Array.isArray(options.eligibleAgentIds);
  const canReuseActivities =
    options.preloadedChannelActivities !== undefined &&
    !options.preloadedActivitiesTruncated;

  const [eligibleRes, presenceRes, activityRes, tokensRes, avatarMaps] =
    await Promise.all([
      hasPreloadedEligible
        ? Promise.resolve({
            data: (options.eligibleAgentIds ?? []).map((agent_id) => ({
              agent_id,
            })),
            error: null,
          })
        : supabase.rpc("get_channel_member_agent_ids", {
            p_channel_id: channelId,
          }),
      options.preloadedPresence !== undefined
        ? Promise.resolve({ agents: options.preloadedPresence, error: null })
        : fetchTeamPresence(supabase),
      canReuseActivities
        ? Promise.resolve({
            data: flattenChannelActivitiesToRawRows(
              options.preloadedChannelActivities!
            ),
            error: null,
          })
        : supabase
            .from("agent_channel_activity")
            .select("agent_id, state, state_detail, state_updated_at")
            .order("state_updated_at", { ascending: false })
            .limit(AGENT_HEALTH_ACTIVITY_LIMIT),
      tokenKnown
        ? options.preloadedTokens !== undefined
          ? Promise.resolve({ tokens: options.preloadedTokens, error: null })
          : fetchOwnerAgentTokenSignals(supabase)
        : Promise.resolve({ tokens: [] as AgentTokenSignal[], error: null }),
      options.preloadedAvatarMaps !== undefined
        ? Promise.resolve(options.preloadedAvatarMaps)
        : fetchWorkspaceAvatarMaps(supabase),
    ]);

  if (eligibleRes.error) {
    return { items: [], error: eligibleRes.error.message };
  }

  const eligibleIds = new Set<string>(
    ((eligibleRes.data ?? []) as Array<{ agent_id: string | null }>)
      .map((row) => row.agent_id)
      .filter((id): id is string => typeof id === "string" && id.length > 0)
  );

  const errorMessage =
    presenceRes.error ??
    activityRes.error?.message ??
    tokensRes.error ??
    null;

  if (eligibleIds.size === 0) {
    return { items: [], error: errorMessage };
  }

  const latestActivityByAgentId = buildLatestActivityMap(
    (activityRes.data ?? []) as unknown as RawActivityRow[],
    (options.now ?? new Date()).getTime()
  );
  const tokensByAgentId = buildTokensByAgentMap(tokensRes.tokens);
  const now = options.now ?? new Date();

  const items: AgentHealthItem[] = presenceRes.agents
    .filter((presence) => eligibleIds.has(presence.agent_id))
    .map((presence) =>
      buildAgentHealthItem({
        presence,
        avatarUrl: avatarMaps.byAgentId[presence.agent_id] ?? null,
        agentTokens: tokensByAgentId.get(presence.agent_id) ?? [],
        latestActivity: latestActivityByAgentId.get(presence.agent_id) ?? null,
        tokenKnown,
        now,
      })
    );

  return { items, error: errorMessage };
}
