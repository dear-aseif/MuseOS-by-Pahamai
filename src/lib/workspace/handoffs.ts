import type { SupabaseClient } from "@supabase/supabase-js";
import type { UserRole } from "@/types/database";

export type HandoffStatus = "pending" | "accepted";

export interface HandoffAgentInfo {
  id: string;
  slug: string;
  name: string;
  brand_color: string;
}

export interface HandoffTaskInfo {
  id: string;
  title: string;
}

export interface TaskHandoffItem {
  id: string;
  project_id: string;
  task_id: string;
  from_agent_id: string;
  to_agent_id: string;
  note: string | null;
  status: HandoffStatus;
  accepted_at: string | null;
  created_at: string;
  task: HandoffTaskInfo | null;
  from_agent: HandoffAgentInfo | null;
  to_agent: HandoffAgentInfo | null;
}

export interface ProjectActivityActorUser {
  id: string;
  full_name: string;
  role: UserRole;
  avatar_url?: string | null;
}

export interface ProjectActivityItem {
  id: string;
  project_id: string;
  actor_user_id: string | null;
  actor_agent_id: string | null;
  event_type: string;
  summary: string;
  created_at: string;
  actor_user: ProjectActivityActorUser | null;
  actor_agent: HandoffAgentInfo | null;
}

interface RawHandoffTaskInfo extends HandoffTaskInfo {
  archived_at?: string | null;
}

interface RawHandoffRow {
  id: string;
  project_id: string;
  task_id: string;
  from_agent_id: string;
  to_agent_id: string;
  note: string | null;
  status: string;
  accepted_at: string | null;
  created_at: string;
  task: RawHandoffTaskInfo | RawHandoffTaskInfo[] | null;
  from_agent: HandoffAgentInfo | HandoffAgentInfo[] | null;
  to_agent: HandoffAgentInfo | HandoffAgentInfo[] | null;
}

interface RawActivityRow {
  id: string;
  project_id: string;
  actor_user_id: string | null;
  actor_agent_id: string | null;
  event_type: string;
  summary: string;
  created_at: string;
  actor_user: ProjectActivityActorUser | ProjectActivityActorUser[] | null;
  actor_agent: HandoffAgentInfo | HandoffAgentInfo[] | null;
}

export const HANDOFF_SELECT = `
  id,
  project_id,
  task_id,
  from_agent_id,
  to_agent_id,
  note,
  status,
  accepted_at,
  created_at,
  task:tasks!task_handoffs_task_id_fkey(id, title, archived_at),
  from_agent:agents!task_handoffs_from_agent_id_fkey(id, slug, name, brand_color),
  to_agent:agents!task_handoffs_to_agent_id_fkey(id, slug, name, brand_color)
`;

const ACTIVITY_SELECT = `
  id,
  project_id,
  actor_user_id,
  actor_agent_id,
  event_type,
  summary,
  created_at,
  actor_user:users!project_activities_actor_user_id_fkey(id, full_name, role, avatar_url),
  actor_agent:agents!project_activities_actor_agent_id_fkey(id, slug, name, brand_color)
`;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function normalizeHandoffRow(row: RawHandoffRow): TaskHandoffItem {
  const rawTask = pickSingle(row.task);
  return {
    id: row.id,
    project_id: row.project_id,
    task_id: row.task_id,
    from_agent_id: row.from_agent_id,
    to_agent_id: row.to_agent_id,
    note: row.note,
    status: row.status === "accepted" ? "accepted" : "pending",
    accepted_at: row.accepted_at,
    created_at: row.created_at,
    task: rawTask ? { id: rawTask.id, title: rawTask.title } : null,
    from_agent: pickSingle(row.from_agent),
    to_agent: pickSingle(row.to_agent),
  };
}

export function normalizeActivityRow(row: RawActivityRow): ProjectActivityItem {
  return {
    id: row.id,
    project_id: row.project_id,
    actor_user_id: row.actor_user_id,
    actor_agent_id: row.actor_agent_id,
    event_type: row.event_type,
    summary: row.summary,
    created_at: row.created_at,
    actor_user: pickSingle(row.actor_user),
    actor_agent: pickSingle(row.actor_agent),
  };
}

export async function fetchProjectHandoffs(
  supabase: SupabaseClient,
  projectId: string
): Promise<{ handoffs: TaskHandoffItem[]; error: string | null }> {
  const { data, error } = await supabase
    .from("task_handoffs")
    .select(HANDOFF_SELECT)
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return { handoffs: [], error: error.message };
  }

  const activeRows = ((data ?? []) as unknown as RawHandoffRow[]).filter((row) => {
    const rawTask = pickSingle(row.task);
    return !rawTask?.archived_at;
  });

  return {
    handoffs: activeRows.map(normalizeHandoffRow),
    error: null,
  };
}

export async function fetchProjectActivities(
  supabase: SupabaseClient,
  projectId: string
): Promise<{ activities: ProjectActivityItem[]; error: string | null }> {
  const { data, error } = await supabase
    .from("project_activities")
    .select(ACTIVITY_SELECT)
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    return { activities: [], error: error.message };
  }

  return {
    activities: ((data ?? []) as unknown as RawActivityRow[]).map(normalizeActivityRow),
    error: null,
  };
}

/**
 * Mencatat satu kejadian penting pada garis waktu proyek di bawah RLS pengguna aktif.
 */
export async function recordProjectActivity(
  supabase: SupabaseClient,
  params: {
    projectId: string;
    actorUserId: string;
    actorAgentId: string | null;
    eventType: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }
): Promise<void> {
  await supabase.from("project_activities").insert({
    project_id: params.projectId,
    actor_user_id: params.actorUserId,
    actor_agent_id: params.actorAgentId,
    event_type: params.eventType,
    summary: params.summary,
    metadata: params.metadata ?? {},
  });
}

export type { RawHandoffRow };
