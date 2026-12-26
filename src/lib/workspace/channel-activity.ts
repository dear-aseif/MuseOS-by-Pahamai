import type { SupabaseClient } from "@supabase/supabase-js";
import { translate, type Locale } from "../i18n.ts";

export type AgentActivityState = "idle" | "reading" | "working";

export const VALID_AGENT_ACTIVITY_STATES = new Set<string>([
  "idle",
  "reading",
  "working",
]);

export const AGENT_ACTIVITY_FRESHNESS_MS = 120 * 1000;
export const MAX_ACTIVITY_DETAIL_LENGTH = 120;

/** Nama event jendela yang disiarkan saat aktivitas agent kanal berubah. */
export const CHANNEL_ACTIVITY_UPDATED_EVENT =
  "museos:channel-activity-updated";

export interface ChannelActivityUpdatedDetail {
  channelId: string;
  activities: ChannelAgentActivity[];
}

export interface ChannelAgentActivityAgent {
  id: string;
  slug: string;
  name: string;
  brand_color: string;
}

export interface ChannelAgentActivity {
  agent_id: string;
  channel_id: string;
  last_read_message_id: string | null;
  last_read_at: string | null;
  state: AgentActivityState;
  effective_state: AgentActivityState;
  state_detail: string | null;
  effective_detail: string | null;
  state_updated_at: string;
  created_at: string;
  agent: ChannelAgentActivityAgent | null;
}

interface RawChannelActivityRow {
  agent_id: string;
  channel_id: string;
  last_read_message_id: string | null;
  last_read_at: string | null;
  state: string;
  state_detail: string | null;
  state_updated_at: string;
  created_at: string;
  agent: ChannelAgentActivityAgent | ChannelAgentActivityAgent[] | null;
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

export function normalizeActivityState(raw: string): AgentActivityState {
  if (raw === "reading" || raw === "working" || raw === "idle") {
    return raw;
  }
  return "idle";
}

/**
 * Menghitung state efektif saat dibaca berdasarkan aturan kesegaran 120 detik.
 * Baris dengan state 'reading' atau 'working' yang state_updated_at-nya lebih tua
 * dari 120 detik dianggap 'idle' tanpa menghapus baris di database.
 */
export function computeEffectiveActivityState(
  state: AgentActivityState,
  stateUpdatedAt: string,
  nowMs: number = Date.now()
): AgentActivityState {
  if (state === "idle") return "idle";
  const ts = Date.parse(stateUpdatedAt);
  if (Number.isNaN(ts)) return "idle";
  if (nowMs - ts > AGENT_ACTIVITY_FRESHNESS_MS) return "idle";
  return state;
}

/**
 * Menghitung kalimat kegiatan efektif saat dibaca berdasarkan aturan kesegaran 120 detik.
 * Mengembalikan null bila state efektif adalah 'idle' atau detail kosong.
 */
export function computeEffectiveActivityDetail(
  state: AgentActivityState,
  stateDetail: string | null | undefined,
  stateUpdatedAt: string,
  nowMs: number = Date.now()
): string | null {
  const effectiveState = computeEffectiveActivityState(
    state,
    stateUpdatedAt,
    nowMs
  );
  if (effectiveState === "idle") return null;
  if (typeof stateDetail !== "string") return null;
  return stateDetail.trim().length > 0 ? stateDetail : null;
}

/**
 * Memformat waktu baca menjadi "HH.MM" pada zona waktu Asia/Makassar (WITA).
 */
export function formatReadTimeWita(iso: string | null): string | null {
  if (!iso) return null;
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return null;
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Makassar",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(dt);
    const hour = parts.find((p) => p.type === "hour")?.value;
    const minute = parts.find((p) => p.type === "minute")?.value;
    if (!hour || !minute) return null;
    return `${hour}.${minute}`;
  } catch {
    return null;
  }
}

export interface OwnMessageReadReceipt {
  agentName: string;
  readTimeWita: string;
}

/**
 * Status baca minimal di bawah pesan terakhir pengguna yang belum dibalas
 * (keputusan Owner 15 Des 2026): terbaca berarti agent sudah menerima dan
 * pesan akan dibalas. Sebelum terbaca, kalimatnya dibuat nyaman untuk user:
 * pesan sudah terkirim dan sedang menunggu balasan, bukan menekankan belum
 * dibaca. Rantai status yang lebih lengkap menyusul sesudah launching.
 */
export function buildOwnMessageReadStatusText(
  receipts: OwnMessageReadReceipt[],
  locale: Locale = "id"
): string {
  if (receipts.length === 0) return translate(locale, "chat.readSentWaiting");
  return translate(locale, "chat.readBy", {
    receipts: receipts
      .map((receipt) => `${receipt.agentName} ${receipt.readTimeWita}`)
      .join(", "),
  });
}

export function normalizeChannelActivityRow(
  row: RawChannelActivityRow,
  nowMs: number = Date.now()
): ChannelAgentActivity {
  const state = normalizeActivityState(row.state);
  const effectiveState = computeEffectiveActivityState(
    state,
    row.state_updated_at,
    nowMs
  );
  const effectiveDetail = computeEffectiveActivityDetail(
    state,
    row.state_detail,
    row.state_updated_at,
    nowMs
  );

  return {
    agent_id: row.agent_id,
    channel_id: row.channel_id,
    last_read_message_id: row.last_read_message_id,
    last_read_at: row.last_read_at,
    state,
    effective_state: effectiveState,
    state_detail: row.state_detail,
    effective_detail: effectiveDetail,
    state_updated_at: row.state_updated_at,
    created_at: row.created_at,
    agent: pickSingle(row.agent),
  };
}

const SINGLE_CHANNEL_ACTIVITY_LIMIT = 100;
export const ACCESSIBLE_CHANNEL_ACTIVITY_LIMIT = 200;

export interface FetchChannelAgentActivityOptions {
  eligibleAgentIds?: string[];
}

export function sortChannelAgentActivities(
  items: ChannelAgentActivity[]
): ChannelAgentActivity[] {
  return [...items].sort((a, b) => {
    const rankA = a.agent ? (AGENT_ORDER[a.agent.slug] ?? 99) : 99;
    const rankB = b.agent ? (AGENT_ORDER[b.agent.slug] ?? 99) : 99;
    if (rankA !== rankB) return rankA - rankB;
    return (a.agent?.name ?? "").localeCompare(b.agent?.name ?? "");
  });
}

/**
 * Memuat aktivitas dan status baca agent pada sebuah kanal di bawah RLS pengguna
 * aktif (tanpa service_role). Hanya mengembalikan baris milik agent yang terikat
 * pada operator anggota kanal tersebut (dan untuk DM, hanya agent pihak lawan
 * bila pihak lawan adalah operator).
 */
export async function fetchChannelAgentActivity(
  supabase: SupabaseClient,
  channelId: string,
  nowMs: number = Date.now(),
  options?: FetchChannelAgentActivityOptions
): Promise<{ activities: ChannelAgentActivity[]; error: string | null }> {
  const hasPreloadedEligible = Array.isArray(options?.eligibleAgentIds);
  const [eligibleRes, activityRes] = await Promise.all([
    hasPreloadedEligible
      ? Promise.resolve({
          data: (options?.eligibleAgentIds ?? []).map((agent_id) => ({
            agent_id,
          })),
          error: null,
        })
      : supabase.rpc("get_channel_member_agent_ids", {
          p_channel_id: channelId,
        }),
    supabase
      .from("agent_channel_activity")
      .select(
        `
        agent_id,
        channel_id,
        last_read_message_id,
        last_read_at,
        state,
        state_detail,
        state_updated_at,
        created_at,
        agent:agents!agent_channel_activity_agent_id_fkey(id, slug, name, brand_color)
      `
      )
      .eq("channel_id", channelId)
      .limit(SINGLE_CHANNEL_ACTIVITY_LIMIT),
  ]);

  if (eligibleRes.error) {
    return { activities: [], error: eligibleRes.error.message };
  }
  if (activityRes.error) {
    return { activities: [], error: activityRes.error.message };
  }

  const eligibleIds = new Set<string>(
    ((eligibleRes.data ?? []) as Array<{ agent_id: string | null }>)
      .map((row) => row.agent_id)
      .filter((id): id is string => typeof id === "string" && id.length > 0)
  );

  if (eligibleIds.size === 0) {
    return { activities: [], error: null };
  }

  const rows = sortChannelAgentActivities(
    ((activityRes.data ?? []) as unknown as RawChannelActivityRow[])
      .filter((row) => eligibleIds.has(row.agent_id))
      .map((row) => normalizeChannelActivityRow(row, nowMs))
  );

  return { activities: rows, error: null };
}

interface RawAccessibleChannelActivityRow extends RawChannelActivityRow {
  channel: { slug: string } | Array<{ slug: string }> | null;
}

/**
 * Memuat aktivitas agent pada seluruh kanal yang dapat diakses pengguna aktif
 * (dikelompokkan berdasarkan slug kanal) di bawah RLS tanpa service_role.
 * Memakai aturan kesegaran 120 detik yang sama melalui normalizeChannelActivityRow
 * dan dibatasi maksimal 200 baris terbaru agar aman terhadap CPU worker.
 */
export async function fetchAccessibleChannelActivities(
  supabase: SupabaseClient,
  nowMs: number = Date.now()
): Promise<{
  activitiesByChannelSlug: Record<string, ChannelAgentActivity[]>;
  truncated: boolean;
  error: string | null;
}> {
  const { data, error } = await supabase
    .from("agent_channel_activity")
    .select(
      `
      agent_id,
      channel_id,
      last_read_message_id,
      last_read_at,
      state,
      state_detail,
      state_updated_at,
      created_at,
      channel:channels!agent_channel_activity_channel_id_fkey(slug),
      agent:agents!agent_channel_activity_agent_id_fkey(id, slug, name, brand_color)
    `
    )
    .order("state_updated_at", { ascending: false })
    .limit(ACCESSIBLE_CHANNEL_ACTIVITY_LIMIT);

  if (error) {
    return {
      activitiesByChannelSlug: {},
      truncated: false,
      error: error.message,
    };
  }

  const rawRows = (data ?? []) as unknown as RawAccessibleChannelActivityRow[];
  const bySlug: Record<string, ChannelAgentActivity[]> = {};
  for (const row of rawRows) {
    const channelRef = pickSingle(row.channel);
    const slug = channelRef?.slug;
    if (!slug) continue;
    const normalized = normalizeChannelActivityRow(row, nowMs);
    if (!bySlug[slug]) {
      bySlug[slug] = [];
    }
    bySlug[slug].push(normalized);
  }

  return {
    activitiesByChannelSlug: bySlug,
    truncated: rawRows.length >= ACCESSIBLE_CHANNEL_ACTIVITY_LIMIT,
    error: null,
  };
}
