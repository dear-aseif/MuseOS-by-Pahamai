import type { SupabaseClient } from "@supabase/supabase-js";
import { withPlatformColumnFallback } from "@/lib/workspace/agent-display-name";
import type { ProjectStatus } from "@/types/database";

export interface ProjectMemberAgent {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  brand_color: string;
}

export interface ProjectChannelSummary {
  id: string;
  slug: string;
  name: string;
  is_archived: boolean;
}

export interface ProjectItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  channel: ProjectChannelSummary | null;
  member_count: number;
  member_agent_ids: string[];
  member_agents: ProjectMemberAgent[];
}

interface RawProjectRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
}

interface RawChannelRow {
  id: string;
  slug: string;
  name: string;
  project_id: string | null;
  is_archived: boolean;
}

interface RawMemberRow {
  channel_id: string;
  user_id: string;
}

interface RawUserRow {
  id: string;
  agent_id: string | null;
}

interface RawAgentRow {
  id: string;
  slug: string;
  name: string;
  brand_color: string;
}

export function slugifyText(input: string): string {
  const base = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "proyek";
}

export function generateShortSuffix(): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function buildProjectCode(name: string): string {
  const prefix = slugifyText(name).replace(/-/g, "").toUpperCase().slice(0, 6) || "PRJ";
  return `PRJ-${prefix}-${generateShortSuffix().slice(0, 4).toUpperCase()}`;
}

export function buildProjectChannelSlug(name: string): string {
  return `proyek-${slugifyText(name)}-${generateShortSuffix().slice(0, 4)}`;
}

/**
 * Memuat daftar proyek yang dapat dilihat pengguna aktif di bawah RLS,
 * beserta ringkasan channel proyek dan keanggotaan agent-nya.
 */
export async function fetchVisibleProjects(
  supabase: SupabaseClient
): Promise<{ projects: ProjectItem[]; error: string | null }> {
  const { data: projectData, error: projectError } = await supabase
    .from("projects")
    .select(
      "id, code, name, description, status, archived_at, created_at, updated_at"
    )
    .is("archived_at", null)
    .neq("status", "archived")
    .order("created_at", { ascending: false });

  if (projectError) {
    return { projects: [], error: projectError.message };
  }

  const rawProjects = (projectData ?? []) as RawProjectRow[];
  if (rawProjects.length === 0) {
    return { projects: [], error: null };
  }

  const projectIds = rawProjects.map((p) => p.id);

  const { data: channelData } = await supabase
    .from("channels")
    .select("id, slug, name, project_id, is_archived")
    .eq("kind", "project")
    .in("project_id", projectIds);

  const rawChannels = (channelData ?? []) as RawChannelRow[];
  const channelByProjectId = new Map<string, ProjectChannelSummary>();
  for (const ch of rawChannels) {
    if (ch.project_id) {
      channelByProjectId.set(ch.project_id, {
        id: ch.id,
        slug: ch.slug,
        name: ch.name,
        is_archived: ch.is_archived,
      });
    }
  }

  const channelIds = rawChannels.map((c) => c.id);
  const membersByChannelId = new Map<string, string[]>();

  if (channelIds.length > 0) {
    const { data: memberData } = await supabase
      .from("channel_members")
      .select("channel_id, user_id")
      .in("channel_id", channelIds);

    for (const row of (memberData ?? []) as RawMemberRow[]) {
      const list = membersByChannelId.get(row.channel_id) ?? [];
      list.push(row.user_id);
      membersByChannelId.set(row.channel_id, list);
    }
  }

  // Petakan user_id -> agent (hanya user dan agent yang terlihat di bawah RLS)
  const allUserIds = Array.from(
    new Set(Array.from(membersByChannelId.values()).flat())
  );
  const agentIdByUserId = new Map<string, string>();
  const agentById = new Map<string, ProjectMemberAgent>();

  if (allUserIds.length > 0) {
    const [{ data: usersData }, { data: agentsData }] = await Promise.all([
      supabase.from("users").select("id, agent_id").in("id", allUserIds),
      withPlatformColumnFallback(
        () =>
          supabase
            .from("agents")
            .select("id, slug, name, platform, brand_color")
            .eq("is_active", true),
        () =>
          supabase
            .from("agents")
            .select("id, slug, name, brand_color")
            .eq("is_active", true)
      ),
    ]);

    for (const u of (usersData ?? []) as RawUserRow[]) {
      if (u.agent_id) {
        agentIdByUserId.set(u.id, u.agent_id);
      }
    }
    for (const a of (agentsData ?? []) as RawAgentRow[]) {
      agentById.set(a.id, a);
    }
  }

  const projects: ProjectItem[] = rawProjects.map((project) => {
    const channel = channelByProjectId.get(project.id) ?? null;
    const memberUserIds = channel ? (membersByChannelId.get(channel.id) ?? []) : [];

    const memberAgentIds: string[] = [];
    const memberAgents: ProjectMemberAgent[] = [];
    const seenAgentIds = new Set<string>();

    for (const uid of memberUserIds) {
      const agentId = agentIdByUserId.get(uid);
      if (agentId && !seenAgentIds.has(agentId)) {
        seenAgentIds.add(agentId);
        memberAgentIds.push(agentId);
        const agent = agentById.get(agentId);
        if (agent) {
          memberAgents.push(agent);
        }
      }
    }

    return {
      ...project,
      archived_at: project.archived_at ?? null,
      channel,
      member_count: memberUserIds.length,
      member_agent_ids: memberAgentIds,
      member_agents: memberAgents,
    };
  });

  return { projects, error: null };
}
