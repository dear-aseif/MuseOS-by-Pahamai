import type { FilteredTask, TaskListFilter } from "@/components/filtered-task-list";
import {
  formatAgentDisplayName,
  withPlatformColumnFallback,
} from "@/lib/workspace/agent-display-name";
import { getTodayWitaDate } from "@/lib/workspace/reports";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SupabaseLike = any;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export interface TaskFilterData {
  tasksByFilter: Record<TaskListFilter, FilteredTask[]>;
  counts: Record<TaskListFilter, number>;
}

/** Saringan tugas lintas proyek untuk Pusat Aktivitas bagian Tugas. */
export async function fetchTaskFilterData(
  supabase: SupabaseLike
): Promise<TaskFilterData> {
  const todayWita = getTodayWitaDate();
  const { data } = await withPlatformColumnFallback<{
    data: unknown;
    error?: { code?: string | null; message?: string | null } | null;
  }>(
    () =>
      supabase
        .from("tasks")
        .select(
          `id, title, status, due_at, project_id,
       project:projects!tasks_project_id_fkey(id, name, status, archived_at),
       agent:agents!tasks_agent_id_fkey(id, slug, name, platform, brand_color)`
        )
        .not("project_id", "is", null)
        .is("archived_at", null)
        .order("due_at", { ascending: true, nullsFirst: false }),
    () =>
      supabase
        .from("tasks")
        .select(
          `id, title, status, due_at, project_id,
       project:projects!tasks_project_id_fkey(id, name, status, archived_at),
       agent:agents!tasks_agent_id_fkey(id, slug, name, brand_color)`
        )
        .not("project_id", "is", null)
        .is("archived_at", null)
        .order("due_at", { ascending: true, nullsFirst: false })
  );

  type Row = {
    id: string;
    title: string;
    status: string;
    due_at: string | null;
    project_id: string;
    project:
      | { id: string; name: string; status: string; archived_at: string | null }
      | Array<{ id: string; name: string; status: string; archived_at: string | null }>
      | null;
    agent:
      | { slug: string; name: string; platform?: string | null }
      | Array<{ slug: string; name: string; platform?: string | null }>
      | null;
  };
  const visible = ((data ?? []) as unknown as Row[]).filter((row) => {
    const project = pickSingle(row.project);
    return Boolean(project && !project.archived_at && project.status !== "archived");
  });
  const isOverdue = (row: Row) => {
    if (row.status === "done" || !row.due_at) return false;
    const dueWita = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Makassar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(row.due_at));
    return dueWita < todayWita;
  };
  const toTask = (row: Row): FilteredTask => {
    const agent = pickSingle(row.agent);
    return {
      id: row.id,
      title: row.title,
      status: row.status,
      due_at: row.due_at,
      isOverdue: isOverdue(row),
      project_id: row.project_id,
      projectName: pickSingle(row.project)?.name ?? "Proyek",
      agentName: agent ? formatAgentDisplayName(agent) : null,
    };
  };
  const tasksByFilter: Record<TaskListFilter, FilteredTask[]> = {
    all: visible.map(toTask),
    todo: visible
      .filter((r) => r.status === "todo" || r.status === "backlog")
      .map(toTask),
    running: visible.filter((r) => r.status === "in_progress").map(toTask),
    review: visible.filter((r) => r.status === "in_review").map(toTask),
    done: visible.filter((r) => r.status === "done").map(toTask),
  };
  const counts = Object.fromEntries(
    Object.entries(tasksByFilter).map(([k, v]) => [k, v.length])
  ) as Record<TaskListFilter, number>;
  return { tasksByFilter, counts };
}
