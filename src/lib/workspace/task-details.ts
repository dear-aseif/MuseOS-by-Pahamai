import type { SupabaseClient } from "@supabase/supabase-js";
import {
  normalizeTaskRow,
  type BoardTaskItem,
  type TaskAgentSummary,
} from "@/lib/workspace/tasks";

export const TASK_ATTACHMENTS_BUCKET = "task-attachments";
export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export interface TaskParticipantUser {
  id: string;
  full_name: string;
  role: string;
  avatar_url?: string | null;
}

export interface TaskCommentItem {
  id: string;
  task_id: string;
  author_user_id: string | null;
  author_agent_id: string | null;
  body: string;
  created_at: string;
  author_user: TaskParticipantUser | null;
  author_agent: TaskAgentSummary | null;
}

export interface TaskAttachmentItem {
  id: string;
  project_id: string | null;
  task_id: string | null;
  agent_id: string | null;
  uploaded_by: string | null;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
  uploader_user: TaskParticipantUser | null;
  uploader_agent: TaskAgentSummary | null;
}

interface RawCommentRow {
  id: string;
  task_id: string;
  author_user_id: string | null;
  author_agent_id: string | null;
  body: string;
  created_at: string;
  author_user: TaskParticipantUser | TaskParticipantUser[] | null;
  author_agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

interface RawAttachmentRow {
  id: string;
  project_id: string | null;
  task_id: string | null;
  agent_id: string | null;
  uploaded_by: string | null;
  storage_bucket: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
  uploader_user: TaskParticipantUser | TaskParticipantUser[] | null;
  uploader_agent: TaskAgentSummary | TaskAgentSummary[] | null;
}

const COMMENT_SELECT = `
  id,
  task_id,
  author_user_id,
  author_agent_id,
  body,
  created_at,
  author_user:users!task_comments_author_user_id_fkey(id, full_name, role, avatar_url),
  author_agent:agents!task_comments_author_agent_id_fkey(id, slug, name, brand_color)
`;

const ATTACHMENT_SELECT = `
  id,
  project_id,
  task_id,
  agent_id,
  uploaded_by,
  storage_bucket,
  storage_path,
  file_name,
  mime_type,
  size_bytes,
  created_at,
  uploader_user:users!files_uploaded_by_fkey(id, full_name, role),
  uploader_agent:agents!files_agent_id_fkey(id, slug, name, brand_color)
`;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function normalizeCommentRow(row: RawCommentRow): TaskCommentItem {
  return {
    id: row.id,
    task_id: row.task_id,
    author_user_id: row.author_user_id,
    author_agent_id: row.author_agent_id,
    body: row.body,
    created_at: row.created_at,
    author_user: pickSingle(row.author_user),
    author_agent: pickSingle(row.author_agent),
  };
}

export function normalizeAttachmentRow(
  row: RawAttachmentRow
): TaskAttachmentItem {
  return {
    id: row.id,
    project_id: row.project_id,
    task_id: row.task_id,
    agent_id: row.agent_id,
    uploaded_by: row.uploaded_by,
    storage_bucket: row.storage_bucket,
    storage_path: row.storage_path,
    file_name: row.file_name,
    mime_type: row.mime_type,
    size_bytes: Number(row.size_bytes ?? 0),
    created_at: row.created_at,
    uploader_user: pickSingle(row.uploader_user),
    uploader_agent: pickSingle(row.uploader_agent),
  };
}

/**
 * Membersihkan nama file untuk digunakan di path Supabase Storage agar aman dari karakter ilegal.
 */
export function sanitizeStorageFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? "lampiran";
  const cleaned = base
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  return cleaned || "lampiran";
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

export async function fetchProjectTaskById(
  supabase: SupabaseClient,
  projectId: string,
  taskId: string
): Promise<{ task: BoardTaskItem | null; error: string | null }> {
  const { data, error } = await supabase
    .from("tasks")
    .select(
      `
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
      agent:agents!tasks_agent_id_fkey(id, slug, name, brand_color)
    `
    )
    .eq("id", taskId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (error || !data) {
    return { task: null, error: error?.message ?? null };
  }

  return {
    task: normalizeTaskRow(data as Parameters<typeof normalizeTaskRow>[0]),
    error: null,
  };
}

export async function fetchTaskComments(
  supabase: SupabaseClient,
  taskId: string
): Promise<{ comments: TaskCommentItem[]; error: string | null }> {
  const { data, error } = await supabase
    .from("task_comments")
    .select(COMMENT_SELECT)
    .eq("task_id", taskId)
    .order("created_at", { ascending: true });

  if (error) {
    return { comments: [], error: error.message };
  }

  const rows = (data ?? []) as unknown as RawCommentRow[];
  return {
    comments: rows.map(normalizeCommentRow),
    error: null,
  };
}

export async function fetchTaskAttachments(
  supabase: SupabaseClient,
  taskId: string
): Promise<{ attachments: TaskAttachmentItem[]; error: string | null }> {
  const { data, error } = await supabase
    .from("files")
    .select(ATTACHMENT_SELECT)
    .eq("task_id", taskId)
    .order("created_at", { ascending: true });

  if (error) {
    return { attachments: [], error: error.message };
  }

  const rows = (data ?? []) as unknown as RawAttachmentRow[];
  return {
    attachments: rows.map(normalizeAttachmentRow),
    error: null,
  };
}

export { COMMENT_SELECT, ATTACHMENT_SELECT };
