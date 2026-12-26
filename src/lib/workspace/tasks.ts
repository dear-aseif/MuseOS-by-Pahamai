import type { SupabaseClient } from "@supabase/supabase-js";
import {
  stripPlatformFromSelect,
  withPlatformColumnFallback,
} from "@/lib/workspace/agent-display-name";
import {
  APPROVAL_CATEGORIES,
  categoryLabel,
  VALID_APPROVAL_CATEGORIES,
  type ApprovalCategory,
} from "@/lib/workspace/approvals";

export type BoardColumnStatus = "todo" | "in_progress" | "in_review" | "done";

export const BOARD_COLUMNS: ReadonlyArray<{
  status: BoardColumnStatus;
  label: string;
}> = [
  { status: "todo", label: "Antrian" },
  { status: "in_progress", label: "Dikerjakan" },
  { status: "in_review", label: "Review" },
  { status: "done", label: "Selesai" },
];

export const VALID_BOARD_STATUSES = new Set<string>(
  BOARD_COLUMNS.map((c) => c.status)
);

export interface TaskPrimaryAction {
  label: string;
  nextStatus: BoardColumnStatus;
}

/**
 * Pemetaan aksi utama per kolom aktif di papan Kanban.
 * Kolom "done" (Selesai) tidak memiliki aksi pindah status maju karena
 * tombol utamanya diganti "Lihat Hasil".
 */
export const TASK_PRIMARY_ACTION_BY_STATUS: Readonly<
  Record<Exclude<BoardColumnStatus, "done">, TaskPrimaryAction>
> = {
  todo: { label: "Mulai Kerjakan", nextStatus: "in_progress" },
  in_progress: { label: "Kirim ke Review", nextStatus: "in_review" },
  in_review: { label: "Tandai Selesai", nextStatus: "done" },
};

export function normalizeBoardStatus(
  status: string | null | undefined
): BoardColumnStatus {
  const normalized = typeof status === "string" ? status.trim().toLowerCase() : "";
  if (normalized === "done") return "done";
  if (normalized === "in_review" || normalized === "review") return "in_review";
  if (normalized === "in_progress" || normalized === "running") {
    return "in_progress";
  }
  return "todo";
}

export function getBoardColumnMeta(
  status: string | null | undefined
): { status: BoardColumnStatus; label: string } {
  const normalized = normalizeBoardStatus(status);
  return (
    BOARD_COLUMNS.find((col) => col.status === normalized) ?? BOARD_COLUMNS[0]
  );
}

export function getBoardStatusLabel(status: string | null | undefined): string {
  return getBoardColumnMeta(status).label;
}

export function getTaskPrimaryAction(
  status: string | null | undefined
): TaskPrimaryAction | null {
  const normalized = normalizeBoardStatus(status);
  if (normalized === "done") return null;
  return TASK_PRIMARY_ACTION_BY_STATUS[normalized];
}

export type TaskPriority = "medium" | "urgent";

export const TASK_PRIORITIES: ReadonlyArray<{
  value: TaskPriority;
  label: string;
}> = [
  { value: "medium", label: "Normal" },
  { value: "urgent", label: "Urgen" },
];

export function getTaskPriorityLabel(priority: TaskPriority): string {
  return priority === "urgent" ? "Urgen" : "Normal";
}

/**
 * Memformat waktu terakhir diubah secara relatif ringkas untuk meta kartu Kanban.
 */
export function formatTaskRelativeUpdatedAt(
  iso: string | null | undefined,
  nowMs: number = Date.now()
): string | null {
  if (!iso) return null;
  const parsedMs = Date.parse(iso);
  if (Number.isNaN(parsedMs)) return null;

  const diffSeconds = Math.max(0, Math.floor((nowMs - parsedMs) / 1000));
  if (diffSeconds < 60) return "Diubah baru saja";

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `Diubah ${diffMinutes} mnt lalu`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `Diubah ${diffHours} jam lalu`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `Diubah ${diffDays} hari lalu`;

  try {
    const shortDate = new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Makassar",
    }).format(new Date(parsedMs));
    return `Diubah ${shortDate}`;
  } catch {
    return null;
  }
}

/**
 * Memformat waktu selesai tugas untuk kartu di kolom Selesai.
 */
export function formatTaskCompletedAt(
  iso: string | null | undefined
): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(parsed);
  } catch {
    return null;
  }
}

export type TaskRiskCategory = ApprovalCategory;

export const TASK_RISK_CATEGORIES = APPROVAL_CATEGORIES;

export function riskCategoryLabel(category: TaskRiskCategory): string {
  return categoryLabel(category);
}

export function normalizeRiskCategory(
  raw: string | null | undefined
): TaskRiskCategory | null {
  if (!raw) return null;
  return VALID_APPROVAL_CATEGORIES.has(raw) ? (raw as TaskRiskCategory) : null;
}

export function parseRiskCategoryInput(raw: unknown): {
  value: TaskRiskCategory | null;
  error: string | null;
} {
  if (raw === null || raw === undefined || raw === "") {
    return { value: null, error: null };
  }
  if (typeof raw !== "string") {
    return { value: null, error: "Format kategori persetujuan tidak valid." };
  }
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { value: null, error: null };
  }
  if (!VALID_APPROVAL_CATEGORIES.has(trimmed)) {
    return { value: null, error: "Kategori persetujuan tidak valid." };
  }
  return { value: trimmed as TaskRiskCategory, error: null };
}

export interface TaskAgentSummary {
  id: string;
  slug: string;
  name: string;
  platform?: string | null;
  brand_color: string;
  avatar_url?: string | null;
}

export interface BoardTaskItem {
  id: string;
  project_id: string;
  agent_id: string;
  title: string;
  description: string | null;
  status: BoardColumnStatus;
  priority: TaskPriority;
  risk_category: TaskRiskCategory | null;
  template_id: string | null;
  template_occurrence_date: string | null;
  due_at: string | null;
  completed_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  agent: TaskAgentSummary | null;
}

interface RawTaskRow {
  id: string;
  project_id: string;
  agent_id: string;
  title: string;
  description: string | null;
  status: string;
  priority?: string | null;
  risk_category?: string | null;
  template_id?: string | null;
  template_occurrence_date?: string | null;
  due_at: string | null;
  completed_at: string | null;
  archived_at?: string | null;
  created_at: string;
  updated_at: string;
  agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

const TASK_SELECT = `
  id,
  project_id,
  agent_id,
  title,
  description,
  status,
  priority,
  risk_category,
  template_id,
  template_occurrence_date,
  due_at,
  completed_at,
  archived_at,
  created_at,
  updated_at,
  agent:agents!tasks_agent_id_fkey(id, slug, name, platform, brand_color)
`;

const TASK_SELECT_LEGACY = stripPlatformFromSelect(TASK_SELECT);

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function normalizeTaskPriority(raw: string | null | undefined): TaskPriority {
  return raw === "urgent" ? "urgent" : "medium";
}

export function parseTaskPriorityInput(raw: unknown): {
  value: TaskPriority;
  error: string | null;
} {
  if (raw === null || raw === undefined || raw === "") {
    return { value: "medium", error: null };
  }
  if (typeof raw !== "string") {
    return { value: "medium", error: "Format prioritas tugas tidak valid." };
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "urgent" || normalized === "urgen") {
    return { value: "urgent", error: null };
  }
  if (normalized === "medium" || normalized === "normal") {
    return { value: "medium", error: null };
  }
  return {
    value: "medium",
    error: "Prioritas tugas harus Normal atau Urgen.",
  };
}

export function normalizeTaskRow(row: RawTaskRow): BoardTaskItem {
  return {
    id: row.id,
    project_id: row.project_id,
    agent_id: row.agent_id,
    title: row.title,
    description: row.description,
    status: normalizeBoardStatus(row.status),
    priority: normalizeTaskPriority(row.priority),
    risk_category: normalizeRiskCategory(row.risk_category),
    template_id: row.template_id ?? null,
    template_occurrence_date: row.template_occurrence_date ?? null,
    due_at: row.due_at,
    completed_at: row.completed_at,
    archived_at: row.archived_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    agent: pickSingle(row.agent),
  };
}

/**
 * Mengonversi input tanggal YYYY-MM-DD menjadi timestamptz akhir hari WIB.
 */
export function parseDueDateInput(raw: unknown): {
  value: string | null;
  error: string | null;
} {
  if (raw === null || raw === undefined || raw === "") {
    return { value: null, error: null };
  }
  if (typeof raw !== "string") {
    return { value: null, error: "Format tenggat tanggal tidak valid." };
  }
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { value: null, error: null };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { value: null, error: "Format tenggat harus YYYY-MM-DD." };
  }
  const parsed = new Date(`${trimmed}T23:59:59+07:00`);
  if (Number.isNaN(parsed.getTime())) {
    return { value: null, error: "Tenggat tanggal tidak valid." };
  }
  return { value: parsed.toISOString(), error: null };
}

/**
 * Memuat seluruh tugas aktif pada satu proyek di bawah RLS pengguna aktif.
 */
export async function fetchProjectTasks(
  supabase: SupabaseClient,
  projectId: string
): Promise<{ tasks: BoardTaskItem[]; error: string | null }> {
  const { data, error } = await withPlatformColumnFallback(
    () =>
      supabase
        .from("tasks")
        .select(TASK_SELECT)
        .eq("project_id", projectId)
        .is("archived_at", null)
        .in("status", ["backlog", "todo", "in_progress", "in_review", "done"])
        .order("created_at", { ascending: true }),
    () =>
      supabase
        .from("tasks")
        .select(TASK_SELECT_LEGACY)
        .eq("project_id", projectId)
        .is("archived_at", null)
        .in("status", ["backlog", "todo", "in_progress", "in_review", "done"])
        .order("created_at", { ascending: true })
  );

  if (error) {
    return { tasks: [], error: error.message };
  }

  const tasks = ((data ?? []) as unknown as RawTaskRow[]).map(normalizeTaskRow);
  return { tasks, error: null };
}

export { TASK_SELECT };
export type { RawTaskRow };
