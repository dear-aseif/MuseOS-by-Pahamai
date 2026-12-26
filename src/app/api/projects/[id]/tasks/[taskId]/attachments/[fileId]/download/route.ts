import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ id: string; taskId: string; fileId: string }>;
}

/**
 * GET /api/projects/[id]/tasks/[taskId]/attachments/[fileId]/download
 * Route unduh aman di bawah RLS pengguna aktif (public.files + storage.objects).
 * Hanya Owner dan anggota proyek yang dapat mengunduh.
 */
async function handleGET(_request: Request, context: RouteContext) {
  const { id: projectId, taskId, fileId } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { data: fileRow, error: fetchError } = await supabase
    .from("files")
    .select(
      "id, project_id, task_id, storage_bucket, storage_path, file_name, mime_type"
    )
    .eq("id", fileId)
    .eq("task_id", taskId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (fetchError || !fileRow) {
    return NextResponse.json(
      { error: "Lampiran tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  const { data: blob, error: downloadError } = await supabase.storage
    .from(fileRow.storage_bucket)
    .download(fileRow.storage_path);

  if (downloadError || !blob) {
    return NextResponse.json(
      { error: "Gagal mengunduh file lampiran." },
      { status: 403 }
    );
  }

  const asciiFallback = fileRow.file_name
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/["\\]/g, "_");
  const encodedFileName = encodeURIComponent(fileRow.file_name);
  const arrayBuffer = await blob.arrayBuffer();

  return new NextResponse(arrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": fileRow.mime_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedFileName}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks/[taskId]/attachments/[fileId]/download" },
  handleGET
);
