import type { SupabaseClient } from "@supabase/supabase-js";
import { withPlatformColumnFallback } from "@/lib/workspace/agent-display-name";
import {
  fetchAgentHealth,
  type AgentHealthItem,
  type AgentHealthStatus,
} from "@/lib/workspace/agent-health";
import {
  computePresenceState,
  type PresenceState,
} from "@/lib/workspace/presence";

export interface StandupAgent {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  division: string;
  brand_color: string;
}

export interface StandupAgentView extends StandupAgent {
  status: AgentHealthStatus;
  presenceState: PresenceState;
  lastSeenWita: string | null;
  reason: AgentHealthItem["reason"];
}

export interface StandupRoomData {
  agents: StandupAgentView[];
  checkedAt: string;
  error: string | null;
}

const AGENT_ORDER: Record<string, number> = {
  elsa: 1,
  sam: 2,
  deva: 3,
  lulu: 4,
};

export function mergeStandupAgents(
  agents: StandupAgent[],
  health: AgentHealthItem[],
  nowMs: number = Date.now()
): StandupAgentView[] {
  return agents.slice(0, 4).map((agent) => {
    const healthItem = health.find((item) => item.agent.id === agent.id);

    return {
      ...agent,
      status: healthItem?.status ?? "offline",
      presenceState: computePresenceState(
        healthItem?.operatorLastSeenAt ?? null,
        nowMs
      ),
      lastSeenWita: healthItem?.latestSignalWita ?? null,
      reason: healthItem?.reason ?? "tidak ada sinyal",
    };
  });
}

export async function fetchStandupRoomData(
  supabase: SupabaseClient
): Promise<StandupRoomData> {
  const now = new Date();
  const [agentsRes, healthRes] = await Promise.all([
    withPlatformColumnFallback(
      () =>
        supabase
          .from("agents")
          .select("id, slug, name, platform, division, brand_color")
          .eq("is_active", true),
      () =>
        supabase
          .from("agents")
          .select("id, slug, name, division, brand_color")
          .eq("is_active", true)
    ),
    fetchAgentHealth(supabase, { now }),
  ]);

  const agents = ((agentsRes.data ?? []) as StandupAgent[]).sort((a, b) => {
    const rankA = AGENT_ORDER[a.slug] ?? 99;
    const rankB = AGENT_ORDER[b.slug] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name);
  });

  return {
    agents: mergeStandupAgents(agents, healthRes.items, now.getTime()),
    checkedAt: now.toISOString(),
    error: agentsRes.error?.message ?? healthRes.error,
  };
}

export function standupStatusLabel(status: AgentHealthStatus): string {
  if (status === "connected") return "Siaga";
  return "Tidak terhubung";
}

export function standupPresenceLabel(state: PresenceState): string {
  if (state === "active") return "membuka MuseOS";
  if (state === "recent") return "baru saja membuka";
  return "tidak membuka";
}
