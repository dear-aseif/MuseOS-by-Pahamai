import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskParticipantUser } from "@/lib/workspace/task-details";
import type { TaskAgentSummary } from "@/lib/workspace/tasks";

export interface ProjectFileTaskRef {
  id: string;
  title: string;
}

export interface ProjectFileItem {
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
  task: ProjectFileTaskRef | null;
}

interface RawProjectFileRow {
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
  task: ProjectFileTaskRef | ProjectFileTaskRef[] | null;
}

const PROJECT_FILE_SELECT = `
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
  uploader_agent:agents!files_agent_id_fkey(id, slug, name, brand_color),
  task:tasks!files_task_id_fkey(id, title)
`;

function pickSingle<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export function normalizeProjectFileRow(
  row: RawProjectFileRow
): ProjectFileItem {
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
    task: pickSingle(row.task),
  };
}

/**
 * Mengambil seluruh file dalam satu proyek (baik file proyek langsung maupun lampiran tugas)
 * di bawah RLS pengguna aktif, diurutkan dari yang terbaru.
 */
export async function fetchProjectFiles(
  supabase: SupabaseClient,
  projectId: string
): Promise<{ files: ProjectFileItem[]; error: string | null }> {
  const { data, error } = await supabase
    .from("files")
    .select(PROJECT_FILE_SELECT)
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (error) {
    return { files: [], error: error.message };
  }

  const rows = (data ?? []) as unknown as RawProjectFileRow[];
  return {
    files: rows.map(normalizeProjectFileRow),
    error: null,
  };
}

export { PROJECT_FILE_SELECT };
