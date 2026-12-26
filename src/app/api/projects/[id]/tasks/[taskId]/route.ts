import { NextRequest, NextResponse } from "next/server";
import { getCurrentProfile } from "@/lib/auth/profile";
import { recordProjectActivity } from "@/lib/workspace/handoffs";
import { fetchVisibleProjects } from "@/lib/workspace/projects";
import {
  BOARD_COLUMNS,
  normalizeRiskCategory,
  normalizeTaskRow,
  parseDueDateInput,
  parseRiskCategoryInput,
  parseTaskPriorityInput,
  TASK_SELECT,
  VALID_BOARD_STATUSES,
  type RawTaskRow,
} from "@/lib/workspace/tasks";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { notifyTaskCompleted } from "@/lib/server/task-completion-notify";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; taskId: string }>;
}

async function handlePATCH(request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  const { id, taskId } = await context.params;
  const { projects } = await fetchVisibleProjects(supabase);
  const project = projects.find((p) => p.id === id) ?? null;

  if (!project) {
    return NextResponse.json(
      { error: "Proyek tidak ditemukan atau akses ditolak." },
      { status: 404 }
    );
  }

  let body: {
    title?: unknown;
    description?: unknown;
    agentId?: unknown;
    dueDate?: unknown;
    status?: unknown;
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
      status?: unknown;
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

  const updates: Record<string, unknown> = {};

  if (body.title !== undefined) {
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
    updates.title = title;
  }

  if (body.description !== undefined) {
    updates.description =
      typeof body.description === "string" && body.description.trim().length > 0
        ? body.description.trim().slice(0, 2000)
        : null;
  }

  if (body.agentId !== undefined) {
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
    updates.agent_id = agentId;
  }

  if (body.dueDate !== undefined) {
    const { value: dueAt, error: dueError } = parseDueDateInput(body.dueDate);
    if (dueError) {
      return NextResponse.json({ error: dueError }, { status: 400 });
    }
    updates.due_at = dueAt;
  }

  if (body.priority !== undefined) {
    const { value: priority, error: priorityError } = parseTaskPriorityInput(
      body.priority
    );
    if (priorityError) {
      return NextResponse.json({ error: priorityError }, { status: 400 });
    }
    updates.priority = priority;
  }

  if (body.riskCategory !== undefined || body.risk_category !== undefined) {
    const rawRisk =
      body.riskCategory !== undefined ? body.riskCategory : body.risk_category;
    const { value: riskCategory, error: riskError } =
      parseRiskCategoryInput(rawRisk);
    if (riskError) {
      return NextResponse.json({ error: riskError }, { status: 400 });
    }
    updates.risk_category = riskCategory;
  }

  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !VALID_BOARD_STATUSES.has(body.status)) {
      return NextResponse.json(
        { error: "Status tugas tidak valid." },
        { status: 400 }
      );
    }
    updates.status = body.status;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      { error: "Tidak ada perubahan yang dikirim." },
      { status: 400 }
    );
  }

  const { data: beforeTask } = await supabase
    .from("tasks")
    .select("id, title, status, risk_category, completed_at")
    .eq("id", taskId)
    .eq("project_id", project.id)
    .is("archived_at", null)
    .maybeSingle();

  if (!beforeTask) {
    return NextResponse.json(
      { error: "Tugas tidak ditemukan atau gagal diperbarui." },
      { status: 404 }
    );
  }

  // Pertahankan completed_at asli bila tugas tetap di status "done" (mis. saat
  // mengedit judul/deskripsi), isi timestamp baru saat baru masuk "done", dan
  // kosongkan kembali bila dipindahkan keluar dari "done".
  if (updates.status !== undefined) {
    if (updates.status === "done") {
      updates.completed_at =
        beforeTask.status === "done" && beforeTask.completed_at
          ? beforeTask.completed_at
          : new Date().toISOString();
    } else {
      updates.completed_at = null;
    }
  }

  // Pengaman T-03: penanda risiko hanya boleh diubah Owner, termasuk
  // mengosongkannya menjadi null. Mengirim nilai yang sama persis bukan
  // perubahan, jadi tetap diizinkan (mis. form detail operator).
  if (
    updates.risk_category !== undefined &&
    updates.risk_category !== beforeTask.risk_category &&
    profile.role !== "owner"
  ) {
    return NextResponse.json(
      {
        code: "RISK_CATEGORY_FORBIDDEN",
        error:
          "Hanya Owner yang dapat mengubah penanda risiko persetujuan (risk_category) tugas.",
      },
      { status: 403 }
    );
  }

  // Pengaman T-03: non-Owner tidak dapat memindahkan tugas berisiko ke
  // 'done' tanpa approval Owner yang approved, bertaut ke tugas ini,
  // kategorinya sama, dan belum terpakai (consumed_at masih kosong).
  // Owner sendiri adalah pemberi persetujuan, jadi boleh langsung.
  // Trigger database trg_tasks_risk_approval_guard menegakkan aturan yang
  // sama dan mengonsumsi approval secara atomik; cek di sini memberi
  // pesan 403 yang jelas sebelum update dicoba.
  const effectiveRiskCategory = normalizeRiskCategory(
    updates.risk_category !== undefined
      ? (updates.risk_category as string | null)
      : beforeTask.risk_category
  );
  if (
    updates.status === "done" &&
    beforeTask.status !== "done" &&
    effectiveRiskCategory !== null &&
    profile.role !== "owner"
  ) {
    // RPC security-definer: baris approvals milik agent rekan satu proyek
    // tidak terlihat operator lewat RLS, tetapi keberadaan approval untuk
    // tugas yang dapat ia akses boleh dijawab sebagai boolean.
    const { data: hasApproval, error: approvalError } = await supabase.rpc(
      "has_unconsumed_task_approval",
      { p_task_id: beforeTask.id, p_category: effectiveRiskCategory }
    );

    if (approvalError || hasApproval !== true) {
      return NextResponse.json(
        {
          code: "APPROVAL_REQUIRED",
          risk_category: effectiveRiskCategory,
          error:
            "Tugas ini ditandai membutuhkan persetujuan Owner sebelum dapat diselesaikan. Ajukan persetujuan untuk tugas ini, tunggu hingga disetujui Owner, lalu coba lagi.",
        },
        { status: 403 }
      );
    }
  }

  // Update bersyarat pada status + risk_category yang baru saja dicek,
  // supaya perubahan bersamaan (mis. Owner baru menandai risiko, atau
  // tugas baru dipindah orang lain) tidak lolos dari cek di atas.
  let updateQuery = supabase
    .from("tasks")
    .update(updates)
    .eq("id", taskId)
    .eq("project_id", project.id)
    .eq("status", beforeTask.status)
    .is("archived_at", null);
  updateQuery =
    beforeTask.risk_category === null
      ? updateQuery.is("risk_category", null)
      : updateQuery.eq("risk_category", beforeTask.risk_category);

  const { data, error } = await updateQuery
    .select(TASK_SELECT)
    .maybeSingle();

  if (error || !data) {
    if (error?.message?.includes("APPROVAL_REQUIRED")) {
      return NextResponse.json(
        {
          code: "APPROVAL_REQUIRED",
          risk_category: effectiveRiskCategory,
          error:
            "Tugas ini ditandai membutuhkan persetujuan Owner sebelum dapat diselesaikan. Ajukan persetujuan untuk tugas ini, tunggu hingga disetujui Owner, lalu coba lagi.",
        },
        { status: 403 }
      );
    }
    if (error?.message?.includes("RISK_CATEGORY_FORBIDDEN")) {
      return NextResponse.json(
        {
          code: "RISK_CATEGORY_FORBIDDEN",
          error:
            "Hanya Owner yang dapat mengubah penanda risiko persetujuan (risk_category) tugas.",
        },
        { status: 403 }
      );
    }
    if (!error) {
      // Baris ada saat dicek tetapi update bersyarat tidak mengenai apa
      // pun: status/penanda risiko berubah bersamaan, minta coba lagi.
      return NextResponse.json(
        {
          code: "TASK_CHANGED",
          error: "Tugas baru saja berubah. Muat ulang lalu coba lagi.",
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "Tugas tidak ditemukan atau gagal diperbarui." },
      { status: 403 }
    );
  }

  const updatedTask = normalizeTaskRow(data as unknown as RawTaskRow);
  const labelOf = (s: string) =>
    BOARD_COLUMNS.find((c) => c.status === s)?.label ?? s;

  const statusChanged =
    updates.status !== undefined &&
    beforeTask &&
    beforeTask.status !== updatedTask.status;

  const detailChanged =
    updates.title !== undefined ||
    updates.description !== undefined ||
    updates.agent_id !== undefined ||
    updates.due_at !== undefined ||
    updates.priority !== undefined ||
    updates.risk_category !== undefined;

  if (statusChanged && beforeTask) {
    await recordProjectActivity(supabase, {
      projectId: project.id,
      actorUserId: user.id,
      actorAgentId: profile.role === "operator" ? profile.agent_id : null,
      eventType: "task_moved",
      summary: `Memindahkan tugas "${updatedTask.title}" dari ${labelOf(beforeTask.status)} ke ${labelOf(updatedTask.status)}.`,
      metadata: {
        task_id: updatedTask.id,
        from_status: beforeTask.status,
        to_status: updatedTask.status,
      },
    });
  }

  if (detailChanged) {
    await recordProjectActivity(supabase, {
      projectId: project.id,
      actorUserId: user.id,
      actorAgentId: profile.role === "operator" ? profile.agent_id : null,
      eventType: "task_updated",
      summary: `Mengubah detail tugas "${updatedTask.title}".`,
      metadata: { task_id: updatedTask.id },
    });
  }

  if (
    beforeTask &&
    beforeTask.status !== "done" &&
    updatedTask.status === "done" &&
    profile.role !== "owner"
  ) {
    await notifyTaskCompleted({
      taskId: updatedTask.id,
      projectId: project.id,
      taskTitle: updatedTask.title,
      projectName: project.name,
      agentId: updatedTask.agent_id,
      agentName: updatedTask.agent?.name ?? profile.full_name ?? "Agent",
    });
  }

  return NextResponse.json(
    { task: updatedTask },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}

async function handleDELETE(_request: NextRequest, context: RouteContext) {
  const { supabase, user, profile } = await getCurrentProfile();
  if (!user || !profile || !profile.is_active) {
    return NextResponse.json({ error: "Belum login." }, { status: 401 });
  }

  if (profile.role !== "owner") {
    return NextResponse.json(
      { error: "Hanya Owner yang dapat menghapus tugas." },
      { status: 403 }
    );
  }

  const { id, taskId } = await context.params;
  const archivedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("tasks")
    .update({ archived_at: archivedAt })
    .eq("id", taskId)
    .eq("project_id", id)
    .is("archived_at", null)
    .select("id, title, archived_at")
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json(
      { error: "Tugas tidak ditemukan atau gagal diarsipkan." },
      { status: error ? 500 : 404 }
    );
  }

  await recordProjectActivity(supabase, {
    projectId: id,
    actorUserId: user.id,
    actorAgentId: null,
    eventType: "task_archived",
    summary: `Mengarsipkan tugas "${data.title}" dari papan.`,
    metadata: { task_id: data.id, archived_at: data.archived_at },
  });

  return NextResponse.json(
    { deletedId: data.id, archivedId: data.id, archivedAt: data.archived_at },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}

export const PATCH = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks/[taskId]" },
  handlePATCH
);
export const DELETE = withApiErrorLogging(
  { source: "web_api", route: "/api/projects/[id]/tasks/[taskId]" },
  handleDELETE
);
