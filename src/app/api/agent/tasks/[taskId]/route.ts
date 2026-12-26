import { NextResponse } from "next/server";
import {
  authenticateAgentRequest,
  getAgentAccessibleProjectIds,
  NO_STORE_HEADERS,
} from "@/lib/agent-api/auth";
import {
  BOARD_COLUMNS,
  normalizeRiskCategory,
  normalizeTaskRow,
  riskCategoryLabel,
  TASK_SELECT,
  VALID_BOARD_STATUSES,
  type RawTaskRow,
} from "@/lib/workspace/tasks";
import { withApiErrorLogging } from "@/lib/server/error-log";
import { notifyTaskCompleted } from "@/lib/server/task-completion-notify";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ taskId: string }>;
}

/**
 * PATCH /api/agent/tasks/[taskId]
 * Mengubah status kolom tugas (todo | in_progress | in_review | done)
 * HANYA untuk tugas yang ditugaskan ke agent token ini pada proyek yang dapat diaksesnya.
 * Memerlukan scope: tasks:write.
 *
 * Pengaman Task 23:
 * - Agent tidak dapat mengubah risk_category lewat API agent (ditolak HTTP 400).
 * - Bila status tujuan adalah 'done' dan tasks.risk_category terisi, wajib ada baris
 *   public.approvals dengan task_id = tugas ini, category = tasks.risk_category,
 *   status = 'approved', dan consumed_at masih kosong (approval sekali pakai per
 *   siklus penyelesaian; approval lama yang sudah terpakai tidak berlaku lagi
 *   sesudah tugas dibuka kembali). Bila tidak ada, ditolak HTTP 403 kode
 *   APPROVAL_REQUIRED. Trigger database trg_tasks_risk_approval_guard menegakkan
 *   aturan yang sama secara atomik dan mengonsumsi approval, sehingga celah
 *   balapan antara cek di sini dan UPDATE tertutup.
 */
async function handlePATCH(request: Request, context: RouteContext) {
  const auth = await authenticateAgentRequest(request, "tasks:write");
  if (!auth.ok) return auth.response;

  const { ctx } = auth;
  const { taskId } = await context.params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json(
      { error: "Format permintaan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const bodyObj = rawBody as Record<string, unknown>;

  // Tolak secara tegas bila agent mencoba mengirim atau mengubah risk_category.
  if ("risk_category" in bodyObj || "riskCategory" in bodyObj) {
    return NextResponse.json(
      {
        code: "RISK_CATEGORY_FORBIDDEN",
        error:
          "Agent tidak dapat mengubah penanda risiko persetujuan (risk_category) melalui API agent.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const nextStatus =
    typeof bodyObj.status === "string" ? bodyObj.status.trim() : "";

  if (!VALID_BOARD_STATUSES.has(nextStatus)) {
    return NextResponse.json(
      { error: "Status tugas tidak valid (todo, in_progress, in_review, done)." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { data: taskRow } = await ctx.admin
    .from("tasks")
    .select(
      "id, project_id, agent_id, title, status, risk_category, project:projects!tasks_project_id_fkey(id, name, status, archived_at)"
    )
    .eq("id", taskId)
    .is("archived_at", null)
    .maybeSingle();

  if (!taskRow || !taskRow.project_id) {
    return NextResponse.json(
      { error: "Tugas tidak ditemukan atau di luar jangkauan agent ini." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const accessibleProjects = await getAgentAccessibleProjectIds(ctx);
  if (
    !accessibleProjects.has(taskRow.project_id) ||
    taskRow.agent_id !== ctx.agent.id
  ) {
    return NextResponse.json(
      {
        error:
          "Agent hanya dapat mengubah status tugas miliknya sendiri pada proyek yang diaksesnya.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const projObj = Array.isArray(taskRow.project)
    ? taskRow.project[0]
    : taskRow.project;
  if (projObj && (projObj.status === "archived" || projObj.archived_at)) {
    return NextResponse.json(
      { error: "Proyek sudah diarsipkan sehingga status tugas tidak dapat diubah." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  // Penegakan pengaman approval saat memindahkan tugas berisiko ke status Selesai ('done').
  const taskRiskCategory = normalizeRiskCategory(taskRow.risk_category);
  if (
    nextStatus === "done" &&
    taskRow.status !== "done" &&
    taskRiskCategory !== null
  ) {
    const { data: approvedRow, error: approvalError } = await ctx.admin
      .from("approvals")
      .select("id")
      .eq("task_id", taskRow.id)
      .eq("category", taskRiskCategory)
      .eq("status", "approved")
      .is("consumed_at", null)
      .order("decided_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();

    if (approvalError || !approvedRow) {
      const categoryName = riskCategoryLabel(taskRiskCategory);
      return NextResponse.json(
        {
          code: "APPROVAL_REQUIRED",
          risk_category: taskRiskCategory,
          error: `Tugas ini ditandai membutuhkan persetujuan Owner untuk kategori ${categoryName} sebelum dapat diselesaikan. Ajukan persetujuan melalui POST /api/agent/approvals dengan task_id dan category "${taskRiskCategory}", tunggu hingga disetujui Owner, lalu coba lagi.`,
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
  }

  // Update bersyarat pada status + risk_category yang baru saja dicek:
  // bila Owner baru menandai risiko atau status berubah bersamaan, update
  // tidak mengenai baris apa pun dan agent diminta mencoba lagi, bukan
  // lolos dari gerbang approval (anti-TOCTOU).
  let updateQuery = ctx.admin
    .from("tasks")
    .update({
      status: nextStatus,
      completed_at: nextStatus === "done" ? new Date().toISOString() : null,
    })
    .eq("id", taskId)
    .eq("agent_id", ctx.agent.id)
    .eq("project_id", taskRow.project_id)
    .eq("status", taskRow.status)
    .is("archived_at", null);
  updateQuery =
    taskRow.risk_category === null
      ? updateQuery.is("risk_category", null)
      : updateQuery.eq("risk_category", taskRow.risk_category);

  const { data: updated, error: updateError } = await updateQuery
    .select(TASK_SELECT)
    .maybeSingle();

  if (updateError || !updated) {
    if (updateError?.message?.includes("APPROVAL_REQUIRED")) {
      const categoryName = taskRiskCategory
        ? riskCategoryLabel(taskRiskCategory)
        : "persetujuan";
      return NextResponse.json(
        {
          code: "APPROVAL_REQUIRED",
          risk_category: taskRiskCategory,
          error: `Tugas ini ditandai membutuhkan persetujuan Owner untuk kategori ${categoryName} sebelum dapat diselesaikan. Ajukan persetujuan melalui POST /api/agent/approvals dengan task_id dan category "${taskRiskCategory}", tunggu hingga disetujui Owner, lalu coba lagi.`,
        },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }
    if (!updateError) {
      return NextResponse.json(
        {
          code: "TASK_CHANGED",
          error: "Status tugas baru saja berubah. Baca ulang tugas lalu coba lagi.",
        },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Gagal memperbarui status tugas." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const normalized = normalizeTaskRow(updated as unknown as RawTaskRow);

  if (taskRow.status !== normalized.status) {
    const labelOf = (s: string) =>
      BOARD_COLUMNS.find((c) => c.status === s)?.label ?? s;
    await ctx.admin.from("project_activities").insert({
      project_id: taskRow.project_id,
      actor_user_id: ctx.operatorUserId,
      actor_agent_id: ctx.agent.id,
      event_type: "task_status_changed",
      summary: `Agent ${ctx.agent.name} memindahkan "${normalized.title}" dari ${labelOf(taskRow.status)} ke ${labelOf(normalized.status)}.`,
      metadata: {
        task_id: normalized.id,
        from_status: taskRow.status,
        to_status: normalized.status,
        via_token_id: ctx.tokenId,
      },
    });
  }

  if (taskRow.status !== "done" && normalized.status === "done") {
    await notifyTaskCompleted({
      taskId: normalized.id,
      projectId: taskRow.project_id,
      taskTitle: normalized.title,
      projectName: projObj?.name ?? "Proyek",
      agentId: normalized.agent_id,
      agentName: normalized.agent?.name ?? ctx.agent.name,
    });
  }

  return NextResponse.json(
    { task: normalized },
    { headers: NO_STORE_HEADERS }
  );
}

export const PATCH = withApiErrorLogging(
  { source: "agent_api", route: "/api/agent/tasks/[taskId]" },
  handlePATCH
);
