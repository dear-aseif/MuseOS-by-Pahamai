import { NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { recordProjectActivity } from "@/lib/workspace/handoffs";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import {
  COMMENT_SELECT,
  fetchProjectTaskById,
  fetchTaskComments,
  normalizeCommentRow,
} from "@/lib/workspace/task-details";
import { withApiErrorLogging } from "@/lib/server/error-log";

const MAX_COMMENT_LENGTH = 4000;

interface RouteContext {
  params: Promise<{ id: string; taskId: string }>;
}

/**
 * GET /api/projects/[id]/tasks/[taskId]/comments
 * Mengambil daftar komentar pada satu tugas (urut lama ke baru) di bawah RLS.
 */
async function handleGET(_request: Request, context: RouteContext) {
  const { id: projectId, taskId } = await context.params;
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

  const { task } = await fetchProjectTaskById(supabase, projectId, taskId);
  if (!task) {
    return NextResponse.json(
      { error: "Tugas tidak ditemukan." },
      { status: 404 }
    );
  }

  const { comments, error } = await fetchTaskComments(supabase, taskId);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat komentar tugas." },
      { status: 500 }
    );
  }

  return NextResponse.json({ comments });
}

/**
 * POST /api/projects/[id]/tasks/[taskId]/comments
 * Menambahkan komentar teks baru pada tugas dan mencatatnya ke garis waktu proyek.
 */
async function handlePOST(request: Request, context: RouteContext) {
  const { id: projectId, taskId } = await context.params;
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

  if (project.status === "archived") {
    return NextResponse.json(
      { error: "Proyek yang diarsipkan tidak dapat menerima komentar baru." },
      { status: 400 }
    );
  }

  const { task } = await fetchProjectTaskById(supabase, projectId, taskId);
  if (!task) {
    return NextResponse.json(
      { error: "Tugas tidak ditemukan." },
      { status: 404 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  const body =
    typeof (rawBody as { body?: unknown })?.body === "string"
      ? (rawBody as { body: string }).body.trim()
      : "";

  if (!body) {
    return NextResponse.json(
      { error: "Isi komentar tidak boleh kosong." },
      { status: 400 }
    );
  }

  if (body.length > MAX_COMMENT_LENGTH) {
    return NextResponse.json(
      { error: `Komentar maksimal ${MAX_COMMENT_LENGTH} karakter.` },
      { status: 400 }
    );
  }

  const { data: inserted, error: insertError } = await supabase
    .from("task_comments")
    .insert({
      task_id: taskId,
      author_user_id: user.id,
      author_agent_id: profile.agent_id,
      body,
    })
    .select(COMMENT_SELECT)
    .single();

  if (insertError || !inserted) {
    return NextResponse.json(
      { error: "Gagal menyimpan komentar tugas." },
      { status: 500 }
    );
  }

  await recordProjectActivity(supabase, {
    projectId,
    actorUserId: user.id,
    actorAgentId: profile.agent_id,
    eventType: "task_comment_added",
    summary: `Menambahkan komentar pada tugas "${task.title}".`,
    metadata: {
      task_id: taskId,
      comment_id: inserted.id,
    },
  });

  return NextResponse.json(
    {
      comment: normalizeCommentRow(
        inserted as unknown as Parameters<typeof normalizeCommentRow>[0]
      ),
    },
    { status: 201 }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks/[taskId]/comments" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks/[taskId]/comments" },
  handlePOST
);
