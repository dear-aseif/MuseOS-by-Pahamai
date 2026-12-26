import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import { withApiErrorLogging } from "@/lib/server/error-log";

interface RouteContext {
  params: Promise<{ id: string; taskId: string; commentId: string }>;
}

/**
 * DELETE /api/projects/[id]/tasks/[taskId]/comments/[commentId]
 * Menghapus komentar: penulis bisa menghapus komentarnya sendiri, Owner bisa menghapus komentar siapa pun.
 */
async function handleDELETE(_request: Request, context: RouteContext) {
  const { id: projectId, taskId, commentId } = await context.params;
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
    .from("task_comments")
    .select("id, task_id, author_user_id")
    .eq("id", commentId)
    .eq("task_id", taskId)
    .maybeSingle();

  if (fetchError || !existing) {
    return NextResponse.json(
      { error: "Komentar tidak ditemukan." },
      { status: 404 }
    );
  }

  const isOwner = profile.role === "owner";
  if (!isOwner && existing.author_user_id !== user.id) {
    return NextResponse.json(
      { error: "Anda hanya dapat menghapus komentar yang Anda tulis sendiri." },
      { status: 403 }
    );
  }

  const { error: deleteError } = await supabase
    .from("task_comments")
    .delete()
    .eq("id", commentId)
    .eq("task_id", taskId);

  if (deleteError) {
    return NextResponse.json(
      { error: "Gagal menghapus komentar." },
      { status: 500 }
    );
  }

  return NextResponse.json({ deletedId: commentId });
}

export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks/[taskId]/comments/[commentId]" },
  handleDELETE
);
