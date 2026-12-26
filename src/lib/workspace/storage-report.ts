import type { SupabaseClient } from "@supabase/supabase-js";

export interface ProjectStorageBreakdown {
  projectId: string | null;
  projectName: string;
  fileCount: number;
  taskAttachmentCount: number;
  projectFileCount: number;
  totalBytes: number;
}

export interface StorageUsageReport {
  totalFiles: number;
  taskAttachmentCount: number;
  projectFileCount: number;
  totalBytes: number;
  bucketName: string;
  byProject: ProjectStorageBreakdown[];
  error: string | null;
}

export function formatBytesId(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2).replace(".", ",")} GB`;
}

/**
 * Menghitung laporan pemakaian penyimpanan file (lampiran tugas + file proyek)
 * dari tabel public.files di bawah RLS Owner (tanpa service_role).
 */
export async function fetchStorageUsageReport(
  supabase: SupabaseClient
): Promise<StorageUsageReport> {
  const [filesRes, projectsRes] = await Promise.all([
    supabase
      .from("files")
      .select("id, project_id, task_id, size_bytes, storage_bucket"),
    supabase.from("projects").select("id, name"),
  ]);

  const errorMessage =
    filesRes.error?.message ?? projectsRes.error?.message ?? null;

  const projectNameById = new Map<string, string>();
  for (const p of (projectsRes.data ?? []) as Array<{ id: string; name: string }>) {
    projectNameById.set(p.id, p.name);
  }

  const rows = (filesRes.data ?? []) as Array<{
    id: string;
    project_id: string | null;
    task_id: string | null;
    size_bytes: number | null;
    storage_bucket: string | null;
  }>;

  let totalBytes = 0;
  let taskAttachmentCount = 0;
  let projectFileCount = 0;

  const grouped = new Map<string, ProjectStorageBreakdown>();

  for (const row of rows) {
    const size = Math.max(0, Number(row.size_bytes ?? 0));
    const isTaskAttachment = Boolean(row.task_id);
    totalBytes += size;
    if (isTaskAttachment) {
      taskAttachmentCount += 1;
    } else {
      projectFileCount += 1;
    }

    const key = row.project_id ?? "__unassigned__";
    const existing = grouped.get(key) ?? {
      projectId: row.project_id,
      projectName: row.project_id
        ? (projectNameById.get(row.project_id) ?? "Proyek")
        : "Lainnya / Tanpa Proyek",
      fileCount: 0,
      taskAttachmentCount: 0,
      projectFileCount: 0,
      totalBytes: 0,
    };

    existing.fileCount += 1;
    if (isTaskAttachment) {
      existing.taskAttachmentCount += 1;
    } else {
      existing.projectFileCount += 1;
    }
    existing.totalBytes += size;
    grouped.set(key, existing);
  }

  const byProject = Array.from(grouped.values()).sort((a, b) => {
    if (b.totalBytes !== a.totalBytes) return b.totalBytes - a.totalBytes;
    return a.projectName.localeCompare(b.projectName);
  });

  return {
    totalFiles: rows.length,
    taskAttachmentCount,
    projectFileCount,
    totalBytes,
    bucketName: "task-attachments",
    byProject,
    error: errorMessage,
  };
}
