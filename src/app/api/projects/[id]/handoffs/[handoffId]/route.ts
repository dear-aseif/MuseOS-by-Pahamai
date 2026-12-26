import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import {
  HANDOFF_SELECT,
  normalizeHandoffRow,
  recordProjectActivity,
  type RawHandoffRow,
} from "@/lib/workspace/handoffs";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import { withApiErrorLogging } from "@/lib/server/error-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; handoffId: string }>;
}

async function handlePATCH(request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  const { id, handoffId } = await context.params;
  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === id) ?? null;

  if (!project) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  let body: { action?: unknown };
  try {
    body = (await request.json()) as { action?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  if (body.action !== "accept") {
    return NextResponse.json(
      { error: "Aksi serah terima tidak valid." },
      { status: 400 }
    );
  }

  const { data: existing } = await supabase
    .from("task_handoffs")
    .select(HANDOFF_SELECT)
    .eq("id", handoffId)
    .eq("project_id", project.id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json(
      { error: "Serah terima tidak ditemukan." },
      { status: 404 }
    );
  }

  const currentHandoff = normalizeHandoffRow(existing as unknown as RawHandoffRow);
  if (currentHandoff.status === "accepted") {
    return NextResponse.json(
      { handoff: currentHandoff },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  // Hanya agent tujuan yang boleh menerima serah terima
  if (
    profile.role !== "operator" ||
    profile.agent_id !== currentHandoff.to_agent_id
  ) {
    return NextResponse.json(
      { error: "Hanya agent tujuan yang dapat menerima serah terima ini." },
      { status: 403 }
    );
  }

  const acceptedAt = new Date().toISOString();
  const { data: updatedData, error: updateErr } = await supabase
    .from("task_handoffs")
    .update({
      status: "accepted",
      accepted_by_user_id: user.id,
      accepted_at: acceptedAt,
    })
    .eq("id", handoffId)
    .eq("project_id", project.id)
    .select(HANDOFF_SELECT)
    .single();

  if (updateErr || !updatedData) {
    return NextResponse.json(
      { error: "Gagal menerima serah terima." },
      { status: 403 }
    );
  }

  const accepted = normalizeHandoffRow(updatedData as unknown as RawHandoffRow);
  const taskTitle = accepted.task?.title ?? "Tugas proyek";
  const fromName = accepted.from_agent?.name ?? "Agent sebelumnya";

  await recordProjectActivity(supabase, {
    projectId: project.id,
    actorUserId: user.id,
    actorAgentId: profile.agent_id,
    eventType: "handoff_accepted",
    summary: `Menerima serah terima tugas "${taskTitle}" dari ${fromName}.`,
    metadata: {
      task_id: accepted.task_id,
      handoff_id: accepted.id,
      from_agent_id: accepted.from_agent_id,
      to_agent_id: accepted.to_agent_id,
    },
  });

  return NextResponse.json(
    { handoff: accepted },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/handoffs/[handoffId]" },
  handlePATCH
);
