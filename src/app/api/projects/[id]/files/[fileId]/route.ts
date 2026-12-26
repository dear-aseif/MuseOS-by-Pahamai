import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ id: string; fileId: string }>;
}

/**
 * DELETE /api/projects/[id]/files/[fileId]
 * Menghapus file proyek (pengunggah bisa hapus miliknya sendiri; Owner bisa hapus file siapa pun).
 */
async function handleDELETE(_request: Request, context: RouteContext) {
  const { id: projectId, fileId } = await context.params;
  const { supabase, user, profile } = await getCurrentProfile();

  if (!user || !profile) {
    return NextResponse.json(
      { error: "Sesi berakhir. Silakan masuk kembali." },
      { status: 401 }
    );
  }

  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  const { data: existing, error: fetchError } = await supabase
    .from("files")
    .select("id, project_id, uploaded_by, storage_bucket, storage_path")
    .eq("id", fileId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "File proyek tidak ditemukan." },
      { status: 404 }
    );
  }

  const isOwner = profile.role === "owner";
  if (!isOwner && existing.uploaded_by !== user.id) {
    return NextResponse.json(
      { error: "Anda hanya dapat menghapus file yang Anda unggah sendiri." },
      { status: 403 }
    );
  }

  const { error: storageDeleteError } = await supabase.storage
    .from(existing.storage_bucket)
    .remove([existing.storage_path]);

  if (storageDeleteError) {
    return NextResponse.json(
      { error: "Gagal menghapus file dari penyimpanan." },
      { status: 500 }
    );
  }

  const { error: dbDeleteError } = await supabase
    .from("files")
    .delete()
    .eq("id", fileId)
    .eq("project_id", projectId);

  if (dbDeleteError) {
    return NextResponse.json(
      { error: "Gagal menghapus metadata file proyek." },
      { status: 500 }
    );
  }

  return NextResponse.json({ deletedId: fileId });
}

export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/files/[fileId]" },
  handleDELETE
);
