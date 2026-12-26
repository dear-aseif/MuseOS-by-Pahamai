import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  fetchProjectHandoffs,
  HANDOFF_SELECT,
  normalizeHandoffRow,
  recordProjectActivity,
  type RawHandoffRow,
} from "@/lib/workspace/handoffs";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import {
  normalizeTaskRow,
  TASK_SELECT,
  type RawTaskRow,
} from "@/lib/workspace/tasks";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function handleGET(_request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  const { id } = await context.params;
  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === id) ?? null;

  if (!project) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  const { handoffs, error } = await fetchProjectHandoffs(supabase, project.id);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar serah terima proyek." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { handoffs },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}

async function handlePOST(request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  const { id } = await context.params;
  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === id) ?? null;

  if (!project) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  if (project.status === "archived") {
    return NextResponse.json(
      { error: "Proyek sudah diarsipkan dan tidak dapat melakukan serah terima." },
      { status: 400 }
    );
  }

  let body: { taskId?: unknown; toAgentId?: unknown; note?: unknown };
  try {
    body = (await request.json()) as {
      taskId?: unknown;
      toAgentId?: unknown;
      note?: unknown;
    };
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  const taskId = typeof body.taskId === "string" ? body.taskId.trim() : "";
  const toAgentId = typeof body.toAgentId === "string" ? body.toAgentId.trim() : "";
  const note =
    typeof body.note === "string" && body.note.trim().length > 0
      ? body.note.trim().slice(0, 1000)
      : null;

  if (!taskId || !toAgentId) {
    return NextResponse.json(
      { error: "Tugas dan agent tujuan wajib dipilih." },
      { status: 400 }
    );
  }

  if (!project.member_agent_ids.includes(toAgentId)) {
    return NextResponse.json(
      { error: "Agent tujuan harus merupakan anggota proyek ini." },
      { status: 400 }
    );
  }

  // Ambil tugas saat ini di bawah RLS
  const { data: currentTask } = await supabase
    .from("tasks")
    .select("id, title, agent_id")
    .eq("id", taskId)
    .eq("project_id", project.id)
    .is("archived_at", null)
    .maybeSingle();

  if (!currentTask) {
    return NextResponse.json(
      { error: "Tugas tidak ditemukan pada proyek ini." },
      { status: 404 }
    );
  }

  if (currentTask.agent_id === toAgentId) {
    return NextResponse.json(
      { error: "Agent tujuan tidak boleh sama dengan penanggung jawab sekarang." },
      { status: 400 }
    );
  }

  const fromAgentId = currentTask.agent_id as string;

  // 1. Pindahkan penanggung jawab tugas ke agent tujuan
  const { data: updatedTaskData, error: updateTaskErr } = await supabase
    .from("tasks")
    .update({ agent_id: toAgentId })
    .eq("id", taskId)
    .eq("project_id", project.id)
    .is("archived_at", null)
    .select(TASK_SELECT)
    .single();

  if (updateTaskErr || !updatedTaskData) {
    return NextResponse.json(
      { error: "Gagal mengubah penanggung jawab tugas." },
      { status: 403 }
    );
  }

  // 2. Simpan catatan serah terima berstatus 'pending' (Menunggu)
  const { data: createdHandoffData, error: handoffErr } = await supabase
    .from("task_handoffs")
    .insert({
      project_id: project.id,
      task_id: taskId,
      from_agent_id: fromAgentId,
      to_agent_id: toAgentId,
      note,
      status: "pending",
      created_by_user_id: user.id,
    })
    .select(HANDOFF_SELECT)
    .single();

  if (handoffErr || !createdHandoffData) {
    // Kembalikan penanggung jawab tugas jika gagal mencatat serah terima
    await supabase
      .from("tasks")
      .update({ agent_id: fromAgentId })
      .eq("id", taskId)
      .eq("project_id", project.id);

    return NextResponse.json(
      { error: "Gagal mencatat serah terima tugas." },
      { status: 403 }
    );
  }

  const handoff = normalizeHandoffRow(createdHandoffData as unknown as RawHandoffRow);
  const fromName = handoff.from_agent?.name ?? "Agent sebelumnya";
  const toName = handoff.to_agent?.name ?? "Agent tujuan";
  const noteSuffix = note ? ` Catatan: "${note}"` : "";

  // 3. Catat kejadian di garis waktu proyek
  await recordProjectActivity(supabase, {
    projectId: project.id,
    actorUserId: user.id,
    actorAgentId: profile.role === "operator" ? profile.agent_id : null,
    eventType: "handoff_created",
    summary: `Menyerahkan tugas "${currentTask.title}" dari ${fromName} ke ${toName}.${noteSuffix}`,
    metadata: {
      task_id: taskId,
      handoff_id: handoff.id,
      from_agent_id: fromAgentId,
      to_agent_id: toAgentId,
    },
  });

  return NextResponse.json(
    {
      handoff,
      task: normalizeTaskRow(updatedTaskData as unknown as RawTaskRow),
    },
    { status: 201, headers: { "Cache-Control": "private, no-store" } }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/handoffs" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/handoffs" },
  handlePOST
);
