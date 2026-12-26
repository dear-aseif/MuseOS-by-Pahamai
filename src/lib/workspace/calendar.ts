import type { SupabaseClient } from "@supabase/supabase-js";
import { getTodayWitaDate } from "@/lib/workspace/reports";
import {
  normalizeBoardStatus,
  type BoardColumnStatus,
  type TaskAgentSummary,
} from "@/lib/workspace/tasks";
import { fetchVisibleProjects } from "@/lib/workspace/projects";

export type CalendarEventCategory = "content" | "maintenance" | "other";

export const CALENDAR_EVENT_CATEGORIES: ReadonlyArray<{
  value: CalendarEventCategory;
  label: string;
}> = [
  { value: "content", label: "Konten" },
  { value: "maintenance", label: "Pemeliharaan" },
  { value: "other", label: "Lainnya" },
];

export const VALID_CALENDAR_CATEGORIES = new Set<string>(
  CALENDAR_EVENT_CATEGORIES.map((c) => c.value)
);

export interface CalendarEventAuthor {
  id: string;
  full_name: string;
  role: string;
}

export interface CalendarProjectOption {
  id: string;
  name: string;
  member_agents?: Array<{ id: string; name: string }>;
}

export interface CalendarEventItem {
  id: string;
  title: string;
  event_date: string; // YYYY-MM-DD (WITA)
  event_time: string | null; // HH:MM (WITA)
  category: CalendarEventCategory;
  description: string | null;
  project_id: string | null;
  project: CalendarProjectOption | null;
  created_by: string | null;
  created_by_agent_id: string | null;
  author_user: CalendarEventAuthor | null;
  author_agent: TaskAgentSummary | null;
  created_at: string;
  updated_at: string;
}

export interface CalendarTaskDueItem {
  id: string;
  project_id: string;
  project_name: string;
  title: string;
  status: BoardColumnStatus;
  is_urgent: boolean;
  due_date: string; // YYYY-MM-DD
  due_at: string;
  is_overdue: boolean;
  agent: TaskAgentSummary | null;
  href: string;
}

export interface CalendarData {
  todayWita: string;
  tasks: CalendarTaskDueItem[];
  events: CalendarEventItem[];
  projects: CalendarProjectOption[];
}

interface RawCalendarEventRow {
  id: string;
  title: string;
  event_date: string;
  event_time: string | null;
  category: string;
  description: string | null;
  project_id: string | null;
  created_by: string | null;
  created_by_agent_id: string | null;
  created_at: string;
  updated_at: string;
  project:
    | (CalendarProjectOption & { status?: string | null; archived_at?: string | null })
    | Array<
        CalendarProjectOption & { status?: string | null; archived_at?: string | null }
      >
    | null;
  author_user: CalendarEventAuthor | CalendarEventAuthor[] | null;
  author_agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

interface RawCalendarTaskRow {
  id: string;
  project_id: string | null;
  title: string;
  status: string;
  priority: string | null;
  due_at: string | null;
  project:
    | (CalendarProjectOption & { status?: string | null; archived_at?: string | null })
    | Array<
        CalendarProjectOption & { status?: string | null; archived_at?: string | null }
      >
    | null;
  agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

export const CALENDAR_EVENT_SELECT = `
  id,
  title,
  event_date,
  event_time,
  category,
  description,
  project_id,
  created_by,
  created_by_agent_id,
  created_at,
  updated_at,
  project:projects!calendar_events_project_id_fkey(id, name),
  author_user:users!calendar_events_created_by_fkey(id, full_name, role),
  author_agent:agents!calendar_events_created_by_agent_id_fkey(id, slug, name, brand_color)
`;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function normalizeCategory(raw: string): CalendarEventCategory {
  if (VALID_CALENDAR_CATEGORIES.has(raw)) {
    return raw as CalendarEventCategory;
  }
  return "other";
}

function normalizeEventTime(raw: string | null): string | null {
  if (!raw) return null;
  const match = raw.match(/^(\d{2}:\d{2})/);
  return match ? match[1] : null;
}

export function calendarCategoryLabel(category: CalendarEventCategory): string {
  return (
    CALENDAR_EVENT_CATEGORIES.find((c) => c.value === category)?.label ??
    "Lainnya"
  );
}

/**
 * Mengekstrak tanggal kalender YYYY-MM-DD dari tasks.due_at secara konsisten
 * dengan parseDueDateInput (yang menyimpan akhir hari +07:00) dan Dashboard Owner.
 */
export function toTaskDueDateString(iso: string): string {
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

export function validateEventDate(raw: unknown): {
  value: string | null;
  error: string | null;
} {
  if (typeof raw !== "string") {
    return { value: null, error: "Tanggal acara wajib diisi." };
  }
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { value: null, error: "Format tanggal acara harus YYYY-MM-DD." };
  }
  const [yStr, mStr, dStr] = trimmed.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return { value: null, error: "Tanggal acara tidak valid." };
  }
  return { value: trimmed, error: null };
}

export function validateEventTime(raw: unknown): {
  value: string | null;
  error: string | null;
} {
  if (raw === null || raw === undefined || raw === "") {
    return { value: null, error: null };
  }
  if (typeof raw !== "string") {
    return { value: null, error: "Format jam acara tidak valid." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: null, error: null };
  }
  const match = trimmed.match(/^(\d{2}):(\d{2})(?::\d{2})?$/);
  if (!match) {
    return { value: null, error: "Format jam acara harus JJ:MM." };
  }
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return { value: null, error: "Jam acara harus antara 00:00 sampai 23:59." };
  }
  return { value: `${match[1]}:${match[2]}`, error: null };
}

export function normalizeCalendarEventRow(
  row: RawCalendarEventRow
): CalendarEventItem {
  return {
    id: row.id,
    title: row.title,
    event_date: row.event_date,
    event_time: normalizeEventTime(row.event_time),
    category: normalizeCategory(row.category),
    description: row.description,
    project_id: row.project_id,
    project: pickSingle(row.project),
    created_by: row.created_by,
    created_by_agent_id: row.created_by_agent_id,
    author_user: pickSingle(row.author_user),
    author_agent: pickSingle(row.author_agent),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Memuat seluruh data Kalender Bersama (tenggat tugas yang dapat diakses,
 * acara bersama, dan daftar proyek yang dapat diakses) di bawah RLS pengguna aktif.
 */
export async function fetchCalendarData(
  supabase: SupabaseClient
): Promise<{ data: CalendarData; error: string | null }> {
  const todayWita = getTodayWitaDate();

  const [tasksRes, eventsRes, visibleProjects] = await Promise.all([
    supabase
      .from("tasks")
      .select(
        `
        id,
        project_id,
        title,
        status,
        priority,
        due_at,
        project:projects!tasks_project_id_fkey(id, name, status, archived_at),
        agent:agents!tasks_agent_id_fkey(id, slug, name, brand_color)
      `
      )
      .not("project_id", "is", null)
      .is("archived_at", null)
      .not("due_at", "is", null)
      .order("due_at", { ascending: true }),
    supabase
      .from("calendar_events")
      .select(CALENDAR_EVENT_SELECT)
      .order("event_date", { ascending: true })
      .order("event_time", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true }),
    fetchVisibleProjects(supabase),
  ]);

  const errorMessage =
    tasksRes.error?.message ??
    eventsRes.error?.message ??
    visibleProjects.error ??
    null;

  const rawTasks = (tasksRes.data ?? []) as unknown as RawCalendarTaskRow[];
  const tasks: CalendarTaskDueItem[] = [];
  for (const row of rawTasks) {
    const project = pickSingle(row.project);
    if (
      !row.project_id ||
      !row.due_at ||
      !project ||
      project.archived_at ||
      project.status === "archived"
    ) {
      continue;
    }
    const dueDate = toTaskDueDateString(row.due_at);
    const status = normalizeBoardStatus(row.status);
    tasks.push({
      id: row.id,
      project_id: row.project_id,
      project_name: project.name,
      title: row.title,
      status,
      is_urgent: row.priority === "urgent",
      due_date: dueDate,
      due_at: row.due_at,
      is_overdue: dueDate < todayWita && status !== "done",
      agent: pickSingle(row.agent),
      href: `/projects/${row.project_id}/tasks/${row.id}`,
    });
  }
  tasks.sort((a, b) => {
    if (a.due_date !== b.due_date) return a.due_date.localeCompare(b.due_date);
    return a.title.localeCompare(b.title);
  });

  const rawEvents = (eventsRes.data ?? []) as unknown as RawCalendarEventRow[];
  const events = rawEvents.map(normalizeCalendarEventRow);

  const projects: CalendarProjectOption[] = visibleProjects.projects.map(
    (p) => ({
      id: p.id,
      name: p.name,
      member_agents: p.member_agents.map((a) => ({ id: a.id, name: a.name })),
    })
  );

  return {
    data: {
      todayWita,
      tasks,
      events,
      projects,
    },
    error: errorMessage,
  };
}
