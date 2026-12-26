import type { SupabaseClient } from "@supabase/supabase-js";
import { withPlatformColumnFallback } from "@/lib/workspace/agent-display-name";
import { getTodayWitaDate } from "@/lib/workspace/reports";

export type PresenceState = "active" | "recent" | "offline";

export const ACTIVE_THRESHOLD_MS = 2 * 60 * 1000; // 2 menit
export const RECENT_THRESHOLD_MS = 10 * 60 * 1000; // 10 menit

export interface AgentPresenceItem {
  agent_id: string;
  agent_slug: string;
  agent_name: string;
  agent_platform?: string | null;
  brand_color: string;
  user_id: string | null;
  last_seen: string | null;
  state: PresenceState;
  label: "Operator membuka" | "Operator baru saja" | "Operator tidak membuka";
  last_seen_wita: string | null;
}

const AGENT_ORDER: Record<string, number> = {
  elsa: 1,
  sam: 2,
  deva: 3,
  lulu: 4,
};

export function computePresenceState(
  lastSeenIso: string | null,
  nowMs: number = Date.now()
): PresenceState {
  if (!lastSeenIso) return "offline";
  const ts = Date.parse(lastSeenIso);
  if (Number.isNaN(ts)) return "offline";
  const diff = nowMs - ts;
  if (diff <= ACTIVE_THRESHOLD_MS) return "active";
  if (diff <= RECENT_THRESHOLD_MS) return "recent";
  return "offline";
}

/**
 * Label kehadiran operator. Ini mengukur operator membuka web MuseOS,
 * bukan keadaan agentnya, jadi labelnya menyebut operator secara
 * eksplisit dan tidak memakai kata online atau offline untuk agent.
 */
export function presenceLabel(
  state: PresenceState
): "Operator membuka" | "Operator baru saja" | "Operator tidak membuka" {
  switch (state) {
    case "active":
      return "Operator membuka";
    case "recent":
      return "Operator baru saja";
    case "offline":
      return "Operator tidak membuka";
  }
}

export function formatLastSeenWita(lastSeenIso: string | null): string | null {
  if (!lastSeenIso) return null;
  try {
    const dt = new Date(lastSeenIso);
    if (Number.isNaN(dt.getTime())) return null;

    const todayWita = getTodayWitaDate();
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Makassar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(dt);
    const y = parts.find((p) => p.type === "year")?.value ?? "";
    const m = parts.find((p) => p.type === "month")?.value ?? "";
    const d = parts.find((p) => p.type === "day")?.value ?? "";
    const dateWita = `${y}-${m}-${d}`;

    const timeText = new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Makassar",
    }).format(dt);

    if (dateWita === todayWita) {
      return `${timeText} WITA`;
    }

    const dayMonth = new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Makassar",
    }).format(dt);

    return `${dayMonth}, ${timeText} WITA`;
  } catch {
    return null;
  }
}

export interface PresenceAgentInput {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  brand_color: string;
}

export interface FetchTeamPresenceOptions {
  preloadedAgents?: PresenceAgentInput[];
  limit?: number;
}

const DEFAULT_PRESENCE_LIMIT = 200;

export interface RawPresenceRow {
  user_id: string;
  agent_id: string | null;
  last_seen: string;
}

export function buildTeamPresenceItems(
  rawAgents: PresenceAgentInput[],
  rawPresence: RawPresenceRow[],
  nowMs: number = Date.now()
): AgentPresenceItem[] {
  const latestByAgentId = new Map<
    string,
    { user_id: string; last_seen: string }
  >();
  for (const row of rawPresence) {
    if (!row.agent_id) continue;
    if (!latestByAgentId.has(row.agent_id)) {
      latestByAgentId.set(row.agent_id, {
        user_id: row.user_id,
        last_seen: row.last_seen,
      });
    }
  }

  const sortedAgents = [...rawAgents].sort((a, b) => {
    const rankA = AGENT_ORDER[a.slug] ?? 99;
    const rankB = AGENT_ORDER[b.slug] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name);
  });

  return sortedAgents.map((agent) => {
    const rec = latestByAgentId.get(agent.id) ?? null;
    const state = computePresenceState(rec?.last_seen ?? null, nowMs);
    return {
      agent_id: agent.id,
      agent_slug: agent.slug,
      agent_name: agent.name,
      agent_platform: agent.platform ?? null,
      brand_color: agent.brand_color,
      user_id: rec?.user_id ?? null,
      last_seen: rec?.last_seen ?? null,
      state,
      label: presenceLabel(state),
      last_seen_wita: formatLastSeenWita(rec?.last_seen ?? null),
    };
  });
}

/**
 * Memuat daftar kehadiran seluruh agent aktif (dihitung saat dibaca dari last_seen)
 * di bawah RLS pengguna aktif. Hanya membaca user_id, agent_id, dan last_seen.
 * Bila daftar agent aktif sudah dimuat pemanggil, query agents dilewati.
 */
export async function fetchTeamPresence(
  supabase: SupabaseClient,
  options?: FetchTeamPresenceOptions
): Promise<{ agents: AgentPresenceItem[]; error: string | null }> {
  const limit = options?.limit ?? DEFAULT_PRESENCE_LIMIT;

  const [agentsRes, presenceRes] = await Promise.all([
    options?.preloadedAgents
      ? Promise.resolve({ data: options.preloadedAgents, error: null })
      : withPlatformColumnFallback(
          () =>
            supabase
              .from("agents")
              .select("id, slug, name, platform, brand_color")
              .eq("is_active", true)
              .limit(DEFAULT_PRESENCE_LIMIT),
          () =>
            supabase
              .from("agents")
              .select("id, slug, name, brand_color")
              .eq("is_active", true)
              .limit(DEFAULT_PRESENCE_LIMIT)
        ),
    supabase
      .from("user_presence")
      .select("user_id, agent_id, last_seen")
      .order("last_seen", { ascending: false })
      .limit(limit),
  ]);

  const errorMessage =
    agentsRes.error?.message ?? presenceRes.error?.message ?? null;

  const rawAgents = (agentsRes.data ?? []) as PresenceAgentInput[];
  const rawPresence = (presenceRes.data ?? []) as RawPresenceRow[];

  return {
    agents: buildTeamPresenceItems(rawAgents, rawPresence),
    error: errorMessage,
  };
}

/**
 * Memperbarui detak jantung (last_seen) pengguna aktif sendiri.
 * Trigger database juga memaksa user_id, agent_id, dan last_seen = now().
 */
export async function recordOwnHeartbeat(
  supabase: SupabaseClient,
  userId: string,
  agentId: string | null
): Promise<{
  presence: { user_id: string; agent_id: string | null; last_seen: string } | null;
  error: string | null;
}> {
  const { data, error } = await supabase
    .from("user_presence")
    .upsert(
      {
        user_id: userId,
        agent_id: agentId,
        last_seen: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    )
    .select("user_id, agent_id, last_seen")
    .maybeSingle();

  if (error || !data) {
    return { presence: null, error: error?.message ?? "Gagal menyimpan detak jantung." };
  }

  return {
    presence: data as {
      user_id: string;
      agent_id: string | null;
      last_seen: string;
    },
    error: null,
  };
}
