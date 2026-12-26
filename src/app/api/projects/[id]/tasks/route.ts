import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { recordProjectActivity } from "@/lib/workspace/handoffs";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import {
  fetchProjectTasks,
  normalizeTaskRow,
  parseDueDateInput,
  parseRiskCategoryInput,
  parseTaskPriorityInput,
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

  const { tasks, error } = await fetchProjectTasks(supabase, project.id);
  if (error) {
    return NextResponse.json(
      { error: "Gagal memuat daftar tugas proyek." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { tasks },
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
      { error: "Proyek sudah diarsipkan dan tidak dapat ditambah tugas baru." },
      { status: 400 }
    );
  }

  let body: {
    title?: unknown;
    description?: unknown;
    agentId?: unknown;
    dueDate?: unknown;
    priority?: unknown;
    riskCategory?: unknown;
    risk_category?: unknown;
  };
  try {
    body = (await request.json()) as {
      title?: unknown;
      description?: unknown;
      agentId?: unknown;
      dueDate?: unknown;
      priority?: unknown;
      riskCategory?: unknown;
      risk_category?: unknown;
    };
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400 }
    );
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return NextResponse.json(
      { error: "Judul tugas wajib diisi." },
      { status: 400 }
    );
  }
  if (title.length > 200) {
    return NextResponse.json(
      { error: "Judul tugas maksimal 200 karakter." },
      { status: 400 }
    );
  }

  const description =
    typeof body.description === "string" && body.description.trim().length > 0
      ? body.description.trim().slice(0, 2000)
      : null;

  const agentId = typeof body.agentId === "string" ? body.agentId.trim() : "";
  if (!agentId) {
    return NextResponse.json(
      { error: "Penanggung jawab wajib dipilih." },
      { status: 400 }
    );
  }

  if (
    project.member_agent_ids.length > 0 &&
    !project.member_agent_ids.includes(agentId)
  ) {
    return NextResponse.json(
      { error: "Penanggung jawab harus berasal dari anggota proyek ini." },
      { status: 400 }
    );
  }

  const { value: dueAt, error: dueError } = parseDueDateInput(body.dueDate);
  if (dueError) {
    return NextResponse.json({ error: dueError }, { status: 400 });
  }

  const { value: priority, error: priorityError } = parseTaskPriorityInput(
    body.priority
  );
  if (priorityError) {
    return NextResponse.json({ error: priorityError }, { status: 400 });
  }

  const rawRiskCategory =
    body.riskCategory !== undefined ? body.riskCategory : body.risk_category;
  const { value: riskCategory, error: riskError } =
    parseRiskCategoryInput(rawRiskCategory);
  if (riskError) {
    return NextResponse.json({ error: riskError }, { status: 400 });
  }

  const { data, error } = await supabase
    .from("tasks")
    .insert({
      project_id: project.id,
      agent_id: agentId,
      created_by: user.id,
      title,
      description,
      status: "todo",
      priority,
      risk_category: riskCategory,
      due_at: dueAt,
    })
    .select(TASK_SELECT)
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: "Tidak dapat membuat tugas pada proyek ini." },
      { status: 403 }
    );
  }

  const createdTask = normalizeTaskRow(data as unknown as RawTaskRow);
  const assigneeName = createdTask.agent?.name ?? "Agent";

  await recordProjectActivity(supabase, {
    projectId: project.id,
    actorUserId: user.id,
    actorAgentId: profile.role === "operator" ? profile.agent_id : null,
    eventType: "task_created",
    summary: `Membuat tugas "${createdTask.title}" untuk ${assigneeName}.`,
    metadata: { task_id: createdTask.id, agent_id: createdTask.agent_id },
  });

  return NextResponse.json(
    { task: createdTask },
    { status: 201, headers: { "Cache-Control": "private, no-store" } }
  );
}

export const GET = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks" },
  handleGET
);
export const POST = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks" },
  handlePOST
);
